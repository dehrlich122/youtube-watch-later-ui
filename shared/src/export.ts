// What the bookmarklet sends to the app (docs/M2/M2.md, "Decided without the owner"), and the messages the two
// tabs exchange. Plain types, constants and one pure validator: no DOM, Node or Workers APIs.
//
// The hand-off, in order:
// 1. The bookmarklet runs on https://www.youtube.com/playlist?list=WL and opens the app's import page in a new tab
//    straight away, while the click still counts as a user action.
// 2. The app tab posts `ready` to `window.opener`, with `YOUTUBE_ORIGIN` as the target origin.
// 3. The bookmarklet scrolls Watch Later to the end, posting `progress` as rows load, then posts `list` (or
//    `error`). It posts only to the app tab, with the app's own origin (built into the bookmarklet) as the target
//    origin, never "*".
// 4. The app posts `received` back once it has validated the list, so the bookmarklet can say it is done.
// If the app tab cannot be opened (a pop-up blocker), the bookmarklet copies `JSON.stringify(payload)` of the same
// `ExportPayload` to the clipboard instead, and the import page's paste box runs it through the same validator.
//
// An absent value is always an absent property (never `null`), here and in `Video`.

/** The shape version of `ExportPayload`. Raise it when the shape changes in a way an older app cannot read. */
export const EXPORT_PAYLOAD_VERSION = 1;

/** The only origin the app accepts hand-off messages from. */
export const YOUTUBE_ORIGIN = "https://www.youtube.com";

/** What an 11-character YouTube video id looks like; the validator and the bookmarklet's reader both use it. */
export const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

/** One row of the Watch Later list, as the bookmarklet read it. */
export interface ExportedVideo {
  /** The 11-character YouTube video id. */
  id: string;
  title: string;
  /** Absent when the row shows no channel (an auto-generated or music item). */
  channelName?: string;
  /** The `UC…` channel id; absent when the page did not give one. */
  channelId?: string;
  /** Whole seconds, above zero; absent when the row shows no length (a live stream or upcoming premiere). */
  lengthSeconds?: number;
  /** Place in the list: 1 for the first row, then 2, 3 and so on, with none skipped or repeated (the row's index + 1). */
  position: number;
  /** The row is a private or deleted video (only shown when "Show unavailable videos" is on). */
  unavailable: boolean;
}

/** Everything one run of the bookmarklet delivers. */
export interface ExportPayload {
  version: typeof EXPORT_PAYLOAD_VERSION;
  /** When the scrape finished, as `Date.prototype.toISOString()` gives it. */
  exportedAt: string;
  /** The bookmarklet's own version, e.g. "1" or "1-local"; recorded in the import log. */
  bookmarkletVersion: string;
  /** The page it ran on: path and `?list=WL` only, never any other query or the hash (e.g. "/playlist?list=WL"). */
  pagePath: string;
  /** How long scrolling and reading took, in whole milliseconds. */
  scrapeMs: number;
  /** The video count in the playlist header, which includes unavailable videos; absent when it could not be read. */
  headerCount?: number;
  /**
   * Unavailable videos that have no row (YouTube's default hides them): the header count minus the rows once the
   * whole list has loaded, never below 0. 0 when the header count is absent.
   */
  hiddenUnavailableCount: number;
  /** In list order (the order the page shows); no id twice. */
  videos: ExportedVideo[];
}

/** The validator's answer: the typed payload, or every reason it was refused. */
export type PayloadCheck = { ok: true; payload: ExportPayload } | { ok: false; reasons: string[] };

/**
 * Checks a value received from the other tab or pasted by the user before anything trusts it.
 *
 * Accepts exactly the `ExportPayload` shape: the right `version`; `exportedAt` a valid ISO timestamp;
 * `bookmarkletVersion` a non-empty string; `pagePath` starting with "/"; `scrapeMs`, `hiddenUnavailableCount` and
 * `headerCount` (when present) whole numbers not below 0; `videos` an array where each `id` is 11 characters of
 * `[A-Za-z0-9_-]`, no id appears twice, `title` is a string, `channelName` and `channelId` are strings when present,
 * `lengthSeconds` is a whole number above 0 when present, `position` is the video's index in `videos` plus 1 (so
 * 1, 2, 3 in order, none repeated or skipped: the import log rebuilds the list by position and relies on it), and
 * `unavailable` is a boolean. Unknown extra properties are allowed and dropped from the returned payload, so a newer bookmarklet's
 * additions do not break an older app. On failure, `reasons` lists every problem found (at most one per field per
 * video), each naming where it is, e.g. "videos[3].id: not an 11-character video id" or, for a position that is a
 * whole number but not the one expected, "videos[2].position: expected 3".
 */
export function validateExportPayload(value: unknown): PayloadCheck {
  const reasons: string[] = [];
  if (!isRecord(value)) return { ok: false, reasons: ["payload: not an object"] };

  if (value.version !== EXPORT_PAYLOAD_VERSION) reasons.push(`version: expected ${EXPORT_PAYLOAD_VERSION}`);
  if (!isIsoTime(value.exportedAt)) reasons.push("exportedAt: not an ISO timestamp");
  if (typeof value.bookmarkletVersion !== "string" || value.bookmarkletVersion === "") {
    reasons.push("bookmarkletVersion: not a non-empty string");
  }
  if (typeof value.pagePath !== "string" || !value.pagePath.startsWith("/")) reasons.push("pagePath: not a path");
  if (!isCount(value.scrapeMs)) reasons.push("scrapeMs: not a whole number");
  if (value.headerCount !== undefined && !isCount(value.headerCount)) reasons.push("headerCount: not a whole number");
  if (!isCount(value.hiddenUnavailableCount)) reasons.push("hiddenUnavailableCount: not a whole number");

  const videos: ExportedVideo[] = [];
  if (!Array.isArray(value.videos)) {
    reasons.push("videos: not an array");
  } else {
    const seen = new Set<string>();
    value.videos.forEach((item: unknown, i) => {
      const video = readVideo(item, i, reasons);
      if (!video) return;
      if (seen.has(video.id)) reasons.push(`videos[${i}].id: appears twice`);
      seen.add(video.id);
      videos.push(video);
    });
  }

  if (reasons.length > 0) return { ok: false, reasons };
  const payload: ExportPayload = {
    version: EXPORT_PAYLOAD_VERSION,
    exportedAt: value.exportedAt as string,
    bookmarkletVersion: value.bookmarkletVersion as string,
    pagePath: value.pagePath as string,
    scrapeMs: value.scrapeMs as number,
    hiddenUnavailableCount: value.hiddenUnavailableCount as number,
    videos,
  };
  if (value.headerCount !== undefined) payload.headerCount = value.headerCount as number;
  return { ok: true, payload };
}

/** Message types, prefixed so they cannot be mistaken for another script's messages on either page. */
export const HANDOFF_MESSAGES = {
  /** App to bookmarklet: the import page has loaded and is listening. */
  ready: "wlo:ready",
  /** App to bookmarklet: the list arrived; whether it was accepted. */
  received: "wlo:received",
  /** Bookmarklet to app: rows loaded so far, while scrolling. */
  progress: "wlo:progress",
  /** Bookmarklet to app: the whole list. */
  list: "wlo:list",
  /** Bookmarklet to app: the scrape failed; nothing more will follow. */
  error: "wlo:error",
} as const;

/**
 * What the app tab posts to the bookmarklet (`window.opener`), always with `YOUTUBE_ORIGIN` as the target origin.
 * The bookmarklet ignores any message whose `event.origin` is not the app's own origin.
 */
export type AppMessage =
  | { type: typeof HANDOFF_MESSAGES.ready }
  | {
      type: typeof HANDOFF_MESSAGES.received;
      accepted: boolean;
      /** Why it was refused (the validator's reasons); empty when accepted. */
      reasons: string[];
    };

/**
 * What the bookmarklet posts to the app tab, always with the app's own origin as the target origin. The app
 * ignores any message whose `event.origin` is not exactly `YOUTUBE_ORIGIN`, and trusts a `list` message's
 * `payload` only after `validateExportPayload` accepts it.
 */
export type BookmarkletMessage =
  | {
      type: typeof HANDOFF_MESSAGES.progress;
      /** Rows loaded so far. */
      loaded: number;
      /** The header's count, when it could be read. */
      total?: number;
    }
  | { type: typeof HANDOFF_MESSAGES.list; payload: ExportPayload }
  | {
      type: typeof HANDOFF_MESSAGES.error;
      /** Plain words for the user, e.g. "This is not the Watch Later page." */
      message: string;
    };

function readVideo(item: unknown, index: number, reasons: string[]): ExportedVideo | null {
  const at = `videos[${index}]`;
  if (!isRecord(item)) {
    reasons.push(`${at}: not an object`);
    return null;
  }
  const before = reasons.length;
  if (typeof item.id !== "string" || !VIDEO_ID_PATTERN.test(item.id)) {
    reasons.push(`${at}.id: not an 11-character video id`);
  }
  if (typeof item.title !== "string") reasons.push(`${at}.title: not a string`);
  if (item.channelName !== undefined && typeof item.channelName !== "string") {
    reasons.push(`${at}.channelName: not a string`);
  }
  if (item.channelId !== undefined && typeof item.channelId !== "string") reasons.push(`${at}.channelId: not a string`);
  if (item.lengthSeconds !== undefined && !(isCount(item.lengthSeconds) && item.lengthSeconds > 0)) {
    reasons.push(`${at}.lengthSeconds: not a whole number above 0`);
  }
  if (!(isCount(item.position) && item.position >= 1)) reasons.push(`${at}.position: not a whole number from 1`);
  else if (item.position !== index + 1) reasons.push(`${at}.position: expected ${index + 1}`);
  if (typeof item.unavailable !== "boolean") reasons.push(`${at}.unavailable: not true or false`);
  if (reasons.length > before) return null;

  const video: ExportedVideo = {
    id: item.id as string,
    title: item.title as string,
    position: item.position as number,
    unavailable: item.unavailable as boolean,
  };
  if (item.channelName !== undefined) video.channelName = item.channelName as string;
  if (item.channelId !== undefined) video.channelId = item.channelId as string;
  if (item.lengthSeconds !== undefined) video.lengthSeconds = item.lengthSeconds as number;
  return video;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isIsoTime(value: unknown): boolean {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) && !Number.isNaN(Date.parse(value));
}
