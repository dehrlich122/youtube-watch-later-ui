// What the browse view does with the list of videos: filter, sort, group, count and pick. Pure functions over
// `Video[]`; none of them changes its input. The doc comments are the contract.
import { FORMATS, type Format, GENRES, type Genre, type Video } from "shared";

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
  /** Section title: the genre, format or channel name (the latest one seen; see `groupVideos`), the bucket's label, or "All videos". */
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
  if (lengthSeconds < 300) return "under-5";
  if (lengthSeconds < 1200) return "5-20";
  if (lengthSeconds < 3600) return "20-60";
  return "over-60";
}

/**
 * The videos that match every filter, in their original order. Hidden videos are always left out.
 *
 * Search: the text is trimmed and split on whitespace; every word has to appear, ignoring case, in the title or
 * the channel name (not necessarily the same one). A blank search matches everything.
 */
export function filterVideos(videos: Video[], filters: Filters): Video[] {
  const words = filters.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return videos.filter((video) => {
    if (video.hidden) return false;
    if (filters.hideWatched && video.watched) return false;
    if (filters.genres.length > 0 && !filters.genres.includes(video.genre)) return false;
    if (filters.formats.length > 0 && !filters.formats.includes(video.format)) return false;
    if (filters.lengths.length > 0 && !filters.lengths.includes(lengthBucket(video.lengthSeconds))) return false;
    if (filters.channelIds.length > 0 && !filters.channelIds.includes(video.channelId)) return false;
    if (words.length === 0) return true;
    const title = video.title.toLowerCase();
    const channel = video.channelName.toLowerCase();
    return words.every((word) => title.includes(word) || channel.includes(word));
  });
}

/**
 * A sorted copy. Ties keep a fixed order: by title (ignoring case and accents), then by id, so the result never
 * depends on the input order.
 */
export function sortVideos(videos: Video[], sort: SortKey): Video[] {
  const primary = (a: Video, b: Video): number => {
    switch (sort) {
      case "saved-newest":
        return compareText(b.firstSeenAt, a.firstSeenAt);
      case "saved-oldest":
        return compareText(a.firstSeenAt, b.firstSeenAt);
      case "uploaded-newest":
        return compareText(b.uploadedAt, a.uploadedAt);
      case "uploaded-oldest":
        return compareText(a.uploadedAt, b.uploadedAt);
      case "shortest":
        return a.lengthSeconds - b.lengthSeconds;
      case "longest":
        return b.lengthSeconds - a.lengthSeconds;
    }
  };
  return [...videos].sort((a, b) => primary(a, b) || byTitleThenId(a, b));
}

/**
 * The videos split into sections. Each video lands in exactly one section; videos keep their input order within
 * a section (so sort first). Empty sections are left out, and an empty input gives no sections at all.
 *
 * Section order: "none" gives one section keyed "all" and labelled "All videos"; "length" follows
 * `LENGTH_BUCKETS`; "genre", "format" and "channel" put the largest section first, ties by label (ignoring case
 * and accents). A channel section is labelled with the `channelName` on that channel's video with the latest
 * `firstSeenAt` (ties by id), so the label does not depend on the input order.
 */
export function groupVideos(videos: Video[], group: GroupKey): VideoGroup[] {
  if (videos.length === 0) return [];
  if (group === "none") return [{ key: "all", label: "All videos", videos: [...videos], ...totals(videos) }];

  const channelLabels = group === "channel" ? latestChannelNames(videos) : new Map<string, string>();
  const sections = new Map<string, VideoGroup>();
  for (const video of videos) {
    const { key, label } = sectionOf(video, group, channelLabels);
    let section = sections.get(key);
    if (!section) {
      section = { key, label, videos: [], count: 0, totalSeconds: 0 };
      sections.set(key, section);
    }
    section.videos.push(video);
    section.count += 1;
    section.totalSeconds += video.lengthSeconds;
  }

  const result = [...sections.values()];
  if (group === "length") {
    return result.sort((a, b) => LENGTH_BUCKETS.indexOf(a.key as LengthBucket) - LENGTH_BUCKETS.indexOf(b.key as LengthBucket));
  }
  return result.sort((a, b) => b.count - a.count || compareText(a.label, b.label) || compareText(a.key, b.key));
}

/** Count and total length of the videos. */
export function totals(videos: Video[]): Totals {
  let totalSeconds = 0;
  for (const video of videos) totalSeconds += video.lengthSeconds;
  return { count: videos.length, totalSeconds };
}

/**
 * For each genre, length bucket and format, how many videos would be shown if that chip were the only choice in
 * its own row while every other filter stayed as it is. Example: the "History" count applies the length, format,
 * channel, search and watched filters but not the genre filter. Every key is present, with 0 when nothing
 * matches. Hidden videos are never counted.
 */
export function chipCounts(videos: Video[], filters: Filters): ChipCounts {
  const genres = Object.fromEntries(GENRES.map((genre) => [genre, 0])) as Record<Genre, number>;
  const lengths = Object.fromEntries(LENGTH_BUCKETS.map((bucket) => [bucket, 0])) as Record<LengthBucket, number>;
  const formats = Object.fromEntries(FORMATS.map((format) => [format, 0])) as Record<Format, number>;
  for (const video of filterVideos(videos, { ...filters, genres: [] })) genres[video.genre] += 1;
  for (const video of filterVideos(videos, { ...filters, lengths: [] })) lengths[lengthBucket(video.lengthSeconds)] += 1;
  for (const video of filterVideos(videos, { ...filters, formats: [] })) formats[video.format] += 1;
  return { genres, lengths, formats };
}

/**
 * The "I have N minutes" picker. `videos` is the already filtered list. Candidates are the videos no longer than
 * `minutes` minutes, ordered longest first (the best use of the time), ties by title (ignoring case and accents) then id. Returns candidate
 * number `attempt` modulo the number of candidates, so attempt 0 is the first suggestion and attempt + 1 always
 * asks for the next one (it wraps around). Returns null when nothing fits or `minutes` is not above zero.
 */
export function pickForMinutes(videos: Video[], minutes: number, attempt: number): MinutesPick | null {
  if (!(minutes > 0)) return null;
  const limit = minutes * 60;
  const candidates = videos
    .filter((video) => video.lengthSeconds <= limit)
    .sort((a, b) => b.lengthSeconds - a.lengthSeconds || byTitleThenId(a, b));
  if (candidates.length === 0) return null;
  const whole = Number.isFinite(attempt) ? Math.floor(attempt) : 0;
  const index = ((whole % candidates.length) + candidates.length) % candidates.length;
  return { video: candidates[index], index, of: candidates.length };
}

const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

/**
 * Text order a person expects: ignoring case and accents, digits by value ("Part 2" before "Part 10"). Strings the
 * collator calls equal fall back to plain code-unit order, so the order is total and the same on every run.
 */
function compareText(a: string, b: string): number {
  return collator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
}

/** Each channel id's name as shown on its video with the latest `firstSeenAt` (ties by id), whatever the input order. */
function latestChannelNames(videos: Video[]): Map<string, string> {
  const latest = new Map<string, Video>();
  for (const video of videos) {
    const seen = latest.get(video.channelId);
    if (!seen || video.firstSeenAt > seen.firstSeenAt || (video.firstSeenAt === seen.firstSeenAt && video.id > seen.id)) {
      latest.set(video.channelId, video);
    }
  }
  return new Map([...latest].map(([channelId, video]) => [channelId, video.channelName]));
}

function byTitleThenId(a: Video, b: Video): number {
  return compareText(a.title, b.title) || compareText(a.id, b.id);
}

function sectionOf(
  video: Video,
  group: Exclude<GroupKey, "none">,
  channelLabels: Map<string, string>,
): { key: string; label: string } {
  switch (group) {
    case "genre":
      return { key: video.genre, label: video.genre };
    case "format":
      return { key: video.format, label: video.format };
    case "channel":
      return { key: video.channelId, label: channelLabels.get(video.channelId) ?? video.channelName };
    case "length": {
      const bucket = lengthBucket(video.lengthSeconds);
      return { key: bucket, label: LENGTH_BUCKET_LABELS[bucket] };
    }
  }
}
