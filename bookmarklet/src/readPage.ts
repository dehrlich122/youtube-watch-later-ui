// Reads the Watch Later list out of the page. Every selector lives here, so a change in YouTube's markup is a fix in
// this one file (the page's structure is in docs/M2/watch-later-page.md). Read by structure, never by English words.
import type { ExportedVideo } from "shared";
import { parseClockDuration } from "./clock";

export const LIST_SELECTOR = "ytd-playlist-video-list-renderer";
const ROW_SELECTOR = `${LIST_SELECTOR} ytd-playlist-video-renderer`;
const CONTINUATION_SELECTOR = `${LIST_SELECTOR} ytd-continuation-item-renderer`;
const HEADER_COUNT_SELECTOR = "ytd-playlist-byline-renderer .metadata-stats yt-formatted-string.byline-item span";

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const CHANNEL_HREF_ID = /\/channel\/(UC[\w-]+)/;
const CHANNEL_ID = /^UC[\w-]+$/;

/** What one reading of the page found. */
export interface ListReading {
  /** The rows that could be read, in page order, numbered 1 to n with no gaps. */
  videos: ExportedVideo[];
  /** How many rows the page has, including the ones left out. */
  rowCount: number;
  /** Rows left out: no readable id, or an id already seen. */
  skipped: number;
  /** The video count in the playlist header (it includes unavailable videos); absent when it cannot be read. */
  headerCount?: number;
}

/** How many rows are on the page now. */
export function countRows(document: Document): number {
  return document.querySelectorAll(ROW_SELECTOR).length;
}

/** True while YouTube still has more rows to load (its continuation element is in the list). */
export function hasMoreToLoad(document: Document): boolean {
  return document.querySelector(CONTINUATION_SELECTOR) !== null;
}

/** The number in the playlist header, from its digits ("1,204 videos" gives 1204); undefined when there is none. */
export function readHeaderCount(document: Document): number | undefined {
  const digits = (document.querySelector(HEADER_COUNT_SELECTOR)?.textContent ?? "").replace(/\D/g, "");
  return digits === "" ? undefined : Number(digits);
}

/** Reads every row on the page, from the row's own `data` object first and from the markup where that is missing. */
export function readList(document: Document): ListReading {
  const rows = Array.from(document.querySelectorAll(ROW_SELECTOR));
  const videos: ExportedVideo[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const video = readVideo(row, videos.length + 1);
    if (!video || seen.has(video.id)) continue;
    seen.add(video.id);
    videos.push(video);
  }
  const reading: ListReading = { videos, rowCount: rows.length, skipped: rows.length - videos.length };
  const headerCount = readHeaderCount(document);
  if (headerCount !== undefined) reading.headerCount = headerCount;
  return reading;
}

function readVideo(row: Element, position: number): ExportedVideo | null {
  const data = (row as { data?: unknown }).data;
  const id = readId(row, data);
  if (id === undefined) return null;
  const video: ExportedVideo = {
    id,
    title: readTitle(row, data),
    position,
    unavailable: field(data, "isPlayable") === false,
  };
  const channelName = readChannelName(row, data);
  if (channelName !== undefined) video.channelName = channelName;
  const channelId = readChannelId(row, data);
  if (channelId !== undefined) video.channelId = channelId;
  const lengthSeconds = readLength(row, data);
  if (lengthSeconds !== undefined) video.lengthSeconds = lengthSeconds;
  return video;
}

function readId(row: Element, data: unknown): string | undefined {
  const fromData = field(data, "videoId");
  if (typeof fromData === "string" && VIDEO_ID.test(fromData)) return fromData;
  const href = row.querySelector("a#video-title")?.getAttribute("href");
  if (!href) return undefined;
  try {
    const fromHref = new URL(href, "https://www.youtube.com").searchParams.get("v");
    return fromHref !== null && VIDEO_ID.test(fromHref) ? fromHref : undefined;
  } catch {
    return undefined;
  }
}

function readTitle(row: Element, data: unknown): string {
  const link = row.querySelector("a#video-title");
  return (
    nonEmpty(link?.getAttribute("title")) ??
    nonEmpty(field(data, "title", "runs", 0, "text")) ??
    nonEmpty(link?.textContent) ??
    ""
  );
}

function readChannelName(row: Element, data: unknown): string | undefined {
  return (
    nonEmpty(row.querySelector("ytd-channel-name a")?.textContent) ??
    nonEmpty(row.querySelector("ytd-channel-name yt-formatted-string#text")?.getAttribute("title")) ??
    nonEmpty(field(data, "shortBylineText", "runs", 0, "text"))
  );
}

function readChannelId(row: Element, data: unknown): string | undefined {
  const fromData = field(data, "shortBylineText", "runs", 0, "navigationEndpoint", "browseEndpoint", "browseId");
  if (typeof fromData === "string" && CHANNEL_ID.test(fromData)) return fromData;
  // A /@handle link is not a channel id, so only a /channel/UC… link counts.
  return CHANNEL_HREF_ID.exec(row.querySelector("ytd-channel-name a")?.getAttribute("href") ?? "")?.[1];
}

function readLength(row: Element, data: unknown): number | undefined {
  const fromData = field(data, "lengthSeconds");
  const seconds = typeof fromData === "string" && /^\d+$/.test(fromData) ? Number(fromData) : fromData;
  if (typeof seconds === "number" && Number.isSafeInteger(seconds) && seconds > 0) return seconds;
  // Only the one badge element: the renderer's whole text holds the clock twice.
  const fromClock = parseClockDuration(row.querySelector(".ytBadgeShapeText")?.textContent ?? "");
  return fromClock !== null && fromClock > 0 ? fromClock : undefined;
}

/** Follows a path of keys and indexes through a value of unknown shape; undefined at the first gap. */
function field(source: unknown, ...path: (string | number)[]): unknown {
  let value = source;
  for (const key of path) {
    if (typeof value !== "object" || value === null) return undefined;
    value = (value as Record<string | number, unknown>)[key];
  }
  return value;
}

function nonEmpty(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}
