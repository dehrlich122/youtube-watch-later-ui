// What the browse view does with the list of videos: filter, sort, group, count and pick. Pure functions over
// `Video[]`; none of them changes its input. Bodies are stubs until M1-1; the doc comments are the contract.
import type { Format, Genre, Video } from "shared";

/** Length buckets, shortest first. Boundaries are in whole minutes and the lower bound is inclusive. */
export const LENGTH_BUCKETS = ["under-5", "5-20", "20-60", "over-60"] as const;
export type LengthBucket = (typeof LENGTH_BUCKETS)[number];

/** Chip labels for the length buckets, as in the M1 spec's sketch. */
export const LENGTH_BUCKET_LABELS: Record<LengthBucket, string> = {
  "under-5": "<5",
  "5-20": "5–20",
  "20-60": "20–60",
  "over-60": "60+",
};

/** Sort orders. "Saved" is the video's `firstSeenAt`, "upload" its `uploadedAt`. */
export const SORT_KEYS = [
  "saved-newest",
  "saved-oldest",
  "uploaded-newest",
  "uploaded-oldest",
  "shortest",
  "longest",
] as const;
export type SortKey = (typeof SORT_KEYS)[number];

export const SORT_LABELS: Record<SortKey, string> = {
  "saved-newest": "Newest saved",
  "saved-oldest": "Oldest saved",
  "uploaded-newest": "Newest upload",
  "uploaded-oldest": "Oldest upload",
  shortest: "Shortest",
  longest: "Longest",
};

/** Ways to split the grid into sections. "none" gives one section holding every video. */
export const GROUP_KEYS = ["none", "genre", "channel", "length", "format"] as const;
export type GroupKey = (typeof GROUP_KEYS)[number];

export const GROUP_LABELS: Record<GroupKey, string> = {
  none: "None",
  genre: "Genre",
  channel: "Channel",
  length: "Length",
  format: "Format",
};

/**
 * Which videos to show. Within one list the choices are alternatives (any of them matches); across fields they
 * all have to match. An empty list means no restriction on that field.
 */
export interface Filters {
  genres: Genre[];
  lengths: LengthBucket[];
  formats: Format[];
  /** `Video.channelId` values. */
  channelIds: string[];
  /** Free text; blank means no search. See `filterVideos`. */
  search: string;
  /** Leave out videos marked watched. */
  hideWatched: boolean;
}

/** How many videos and how long they run in total. */
export interface Totals {
  count: number;
  totalSeconds: number;
}

/** One titled section of the grid. */
export interface VideoGroup extends Totals {
  /** Stable key for React: the genre, format, bucket or channel id, or "all" for the "none" grouping. */
  key: string;
  /** Section title: the genre, format or channel name, the bucket's label, or "All videos". */
  label: string;
  videos: Video[];
}

/** How many videos each chip would show if chosen, given the other filters. */
export interface ChipCounts {
  genres: Record<Genre, number>;
  lengths: Record<LengthBucket, number>;
  formats: Record<Format, number>;
}

/** A suggestion from the "I have N minutes" picker. */
export interface MinutesPick {
  video: Video;
  /** Position of `video` among the candidates, from 0. */
  index: number;
  /** How many candidates there are; at least 1. */
  of: number;
}

/**
 * The bucket a length falls in: under 5 minutes (below 300 s), 5 to 20 (300 s up to but not including 1200 s),
 * 20 to 60 (1200 s up to but not including 3600 s), over 60 (3600 s and above).
 */
export function lengthBucket(lengthSeconds: number): LengthBucket {
  throw new Error(`not implemented: lengthBucket(${lengthSeconds})`);
}

/**
 * The videos that match every filter, in their original order. Hidden videos are always left out.
 *
 * Search: the text is trimmed and split on whitespace; every word has to appear, ignoring case, in the title or
 * the channel name (not necessarily the same one). A blank search matches everything.
 */
export function filterVideos(videos: Video[], filters: Filters): Video[] {
  throw new Error(`not implemented: filterVideos(${videos.length}, ${filters.search})`);
}

/**
 * A sorted copy. Ties keep a fixed order: by title, then by id, so the result never depends on the input order.
 */
export function sortVideos(videos: Video[], sort: SortKey): Video[] {
  throw new Error(`not implemented: sortVideos(${videos.length}, ${sort})`);
}

/**
 * The videos split into sections. Each video lands in exactly one section; videos keep their input order within
 * a section (so sort first). Empty sections are left out, and an empty input gives no sections at all.
 *
 * Section order: "none" gives one section keyed "all" and labelled "All videos"; "length" follows
 * `LENGTH_BUCKETS`; "genre", "format" and "channel" put the largest section first, ties by label.
 */
export function groupVideos(videos: Video[], group: GroupKey): VideoGroup[] {
  throw new Error(`not implemented: groupVideos(${videos.length}, ${group})`);
}

/** Count and total length of the videos. */
export function totals(videos: Video[]): Totals {
  throw new Error(`not implemented: totals(${videos.length})`);
}

/**
 * For each genre, length bucket and format, how many videos would be shown if that chip were the only choice in
 * its own row while every other filter stayed as it is. Example: the "History" count applies the length, format,
 * channel, search and watched filters but not the genre filter. Every key is present, with 0 when nothing
 * matches. Hidden videos are never counted.
 */
export function chipCounts(videos: Video[], filters: Filters): ChipCounts {
  throw new Error(`not implemented: chipCounts(${videos.length}, ${filters.search})`);
}

/**
 * The "I have N minutes" picker. `videos` is the already filtered list. Candidates are the videos no longer than
 * `minutes` minutes, ordered longest first (the best use of the time), ties by title then id. Returns candidate
 * number `attempt` modulo the number of candidates, so attempt 0 is the first suggestion and attempt + 1 always
 * asks for the next one (it wraps around). Returns null when nothing fits or `minutes` is not above zero.
 */
export function pickForMinutes(videos: Video[], minutes: number, attempt: number): MinutesPick | null {
  throw new Error(`not implemented: pickForMinutes(${videos.length}, ${minutes}, ${attempt})`);
}
