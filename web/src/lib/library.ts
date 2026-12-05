// What the browse view does with the list of videos: filter, sort, group, count and pick. Pure functions over
// `Video[]`; none of them changes its input. The doc comments are the contract.
//
// Since M2 a video may lack its channel, length and every classified field (genre, format, upload date, summary;
// see `Video`). Each function says what it does with a missing value. On fully classified videos (the sample) the
// behaviour is exactly M1's.
import { FORMATS, type Format, GENRES, type Genre, isClassifiedUnderCurrentList, type Video } from "shared";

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
 * The key of the section (in `groupVideos`) and of the channel (in `channelKey`) for a video that lacks the field.
 * No genre, format, length bucket or `UC…` channel id is spelled this way, so it cannot collide with a real one.
 */
export const MISSING_KEY = "none";

/** Section titles for the videos that lack the field being grouped on. */
export const MISSING_LABELS: Record<Exclude<GroupKey, "none">, string> = {
  genre: "No genre yet",
  format: "No format yet",
  length: "No length",
  channel: "No channel",
};

/**
 * Which videos to show. Within one list the choices are alternatives (any of them matches); across fields they
 * all have to match. An empty list means no restriction on that field.
 */
export interface Filters {
  genres: Genre[];
  lengths: LengthBucket[];
  formats: Format[];
  /** `channelKey` values: the `Video.channelId` for every video that has one. */
  channelIds: string[];
  /** Free text; blank means no search. See `filterVideos`. */
  search: string;
  /** Include videos marked watched (left out otherwise). */
  showWatched: boolean;
  /** Include videos marked hidden (left out otherwise). */
  showHidden: boolean;
}

/** How many videos and how long they run in total. */
export interface Totals {
  count: number;
  totalSeconds: number;
}

/** One titled section of the grid. */
export interface VideoGroup extends Totals {
  /** Stable key for React: the genre, format, bucket or `channelKey`, `MISSING_KEY`, or "all" for the "none" grouping. */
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

/** Which of the optional fields at least one video in a list has. See `presentFields`. */
export interface PresentFields {
  genre: boolean;
  format: boolean;
  uploadedAt: boolean;
  /** A channel name or a channel id. */
  channel: boolean;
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
 * What stands in for a video's channel when filtering and grouping: its `channelId`; for a video with a channel
 * name but no id, "name:" followed by the name (so those videos still group together); for a video with neither,
 * `MISSING_KEY`. Channel ids start with "UC", so the three kinds never collide.
 */
export function channelKey(video: Video): string {
  if (video.channelId !== undefined) return video.channelId;
  if (video.channelName !== undefined) return `name:${video.channelName}`;
  return MISSING_KEY;
}

/**
 * The videos that match every filter, in their original order. Unavailable videos are always left out; watched ones unless `showWatched`, hidden ones unless `showHidden`.
 *
 * A video that lacks a field never matches a non-empty filter on that field: with no genre it matches no genre
 * chip, with no format no format chip, with no length no length chip. The channel filter compares `channelKey`.
 *
 * Search: the text is trimmed and split on whitespace; every word has to appear, ignoring case, in the title or
 * the channel name (not necessarily the same one); a missing channel name counts as empty. The summary is not
 * searched, so a missing one changes nothing. A blank search matches everything.
 */
export function filterVideos(videos: Video[], filters: Filters): Video[] {
  const words = filters.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return videos.filter((video) => {
    if (video.unavailable) return false;
    if (video.hidden && !filters.showHidden) return false;
    if (video.watched && !filters.showWatched) return false;
    if (filters.genres.length > 0 && !(video.genre && filters.genres.includes(video.genre))) return false;
    if (filters.formats.length > 0 && !(video.format && filters.formats.includes(video.format))) return false;
    if (filters.lengths.length > 0) {
      if (video.lengthSeconds === undefined || !filters.lengths.includes(lengthBucket(video.lengthSeconds))) return false;
    }
    if (filters.channelIds.length > 0 && !filters.channelIds.includes(channelKey(video))) return false;
    if (words.length === 0) return true;
    const title = video.title.toLowerCase();
    const channel = (video.channelName ?? "").toLowerCase();
    return words.every((word) => title.includes(word) || channel.includes(word));
  });
}

/**
 * A sorted copy. Ties keep a fixed order: by title (ignoring case and accents), then by id, so the result never
 * depends on the input order.
 *
 * Videos that lack the field sorted on (no `uploadedAt` for the two upload sorts, no `lengthSeconds` for shortest
 * and longest) come after all the others in both directions, in the tie order among themselves. `firstSeenAt` is
 * never missing.
 *
 * In the two "saved" sorts, videos with the same `firstSeenAt` (everything from one import has the same one) come
 * in `position` order, lowest first in both directions, before the title tie-break, so a first import shows in
 * Watch Later order. A video without a position comes after those that have one.
 */
export function sortVideos(videos: Video[], sort: SortKey): Video[] {
  const primary = (a: Video, b: Video): number => {
    switch (sort) {
      case "saved-newest":
        return compareText(b.firstSeenAt, a.firstSeenAt) || byPosition(a, b);
      case "saved-oldest":
        return compareText(a.firstSeenAt, b.firstSeenAt) || byPosition(a, b);
      case "uploaded-newest":
        return missingLast(a.uploadedAt, b.uploadedAt, (x, y) => compareText(y, x));
      case "uploaded-oldest":
        return missingLast(a.uploadedAt, b.uploadedAt, compareText);
      case "shortest":
        return missingLast(a.lengthSeconds, b.lengthSeconds, (x, y) => x - y);
      case "longest":
        return missingLast(a.lengthSeconds, b.lengthSeconds, (x, y) => y - x);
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
 * and accents). Channels are told apart by `channelKey`. A channel section is labelled with the `channelName` on
 * that channel's video with the latest `firstSeenAt` (ties by id), so the label does not depend on the input order.
 *
 * Videos that lack the field grouped on (no genre, no format, no length, or neither channel name nor id) share one
 * section keyed `MISSING_KEY` and labelled "No genre yet", "No format yet", "No length" or "No channel", which
 * comes last whatever its size.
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
    section.totalSeconds += video.lengthSeconds ?? 0;
  }

  const result = [...sections.values()];
  const missing = (a: VideoGroup, b: VideoGroup) => Number(a.key === MISSING_KEY) - Number(b.key === MISSING_KEY);
  if (group === "length") {
    return result.sort(
      (a, b) =>
        missing(a, b) || LENGTH_BUCKETS.indexOf(a.key as LengthBucket) - LENGTH_BUCKETS.indexOf(b.key as LengthBucket),
    );
  }
  return result.sort(
    (a, b) => missing(a, b) || b.count - a.count || compareText(a.label, b.label) || compareText(a.key, b.key),
  );
}

/**
 * The list as the web shows it: a video labelled under an older genre list (it has a `classification` but not one
 * from the current `LABELS_VERSION`, QA-006) is shown as unlabelled, so `genre`, `subTopics`, `format`, `energy` and
 * `summary` are left off a copy of it. Every other video (current labels, no labels, the sample) is the same object,
 * and the same array comes back when nothing changed, so memoising on the result holds.
 */
export function withCurrentLabels(videos: Video[]): Video[] {
  let changed = false;
  const result = videos.map((video) => {
    if (video.classification === undefined || isClassifiedUnderCurrentList(video)) return video;
    changed = true;
    const { genre: _genre, subTopics: _subTopics, format: _format, energy: _energy, summary: _summary, ...rest } = video;
    return rest;
  });
  return changed ? result : videos;
}

/** Count and total length of the videos. A video with no length is counted but adds nothing to the total. */
export function totals(videos: Video[]): Totals {
  let totalSeconds = 0;
  for (const video of videos) totalSeconds += video.lengthSeconds ?? 0;
  return { count: videos.length, totalSeconds };
}

/**
 * For each genre, length bucket and format, how many videos would be shown if that chip were the only choice in
 * its own row while every other filter stayed as it is. Example: the "History" count applies the length, format,
 * channel, search, watched and hidden filters but not the genre filter. Every key is present, with 0 when nothing
 * matches. A video the view leaves out (unavailable, or watched or hidden without its "show" choice) is never counted, and a video that lacks a genre, length or format is
 * counted under no chip in that row.
 */
export function chipCounts(videos: Video[], filters: Filters): ChipCounts {
  const genres = Object.fromEntries(GENRES.map((genre) => [genre, 0])) as Record<Genre, number>;
  const lengths = Object.fromEntries(LENGTH_BUCKETS.map((bucket) => [bucket, 0])) as Record<LengthBucket, number>;
  const formats = Object.fromEntries(FORMATS.map((format) => [format, 0])) as Record<Format, number>;
  // A genre or format outside the lists (a label from an older list that got through) is counted under no chip.
  for (const video of filterVideos(videos, { ...filters, genres: [] })) if (video.genre && video.genre in genres) genres[video.genre] += 1;
  for (const video of filterVideos(videos, { ...filters, lengths: [] })) {
    if (video.lengthSeconds !== undefined) lengths[lengthBucket(video.lengthSeconds)] += 1;
  }
  for (const video of filterVideos(videos, { ...filters, formats: [] })) if (video.format && video.format in formats) formats[video.format] += 1;
  return { genres, lengths, formats };
}

/**
 * The "I have N minutes" picker. `videos` is the already filtered list. Candidates are the videos no longer than
 * `minutes` minutes, ordered longest first (the best use of the time), ties by title (ignoring case and accents) then id. Returns candidate
 * number `attempt` modulo the number of candidates, so attempt 0 is the first suggestion and attempt + 1 always
 * asks for the next one (it wraps around). Returns null when nothing fits or `minutes` is not above zero. A video
 * with no length is never a candidate.
 */
export function pickForMinutes(videos: Video[], minutes: number, attempt: number): MinutesPick | null {
  if (!(minutes > 0)) return null;
  const limit = minutes * 60;
  const candidates = videos
    .filter((video) => video.lengthSeconds !== undefined && video.lengthSeconds <= limit)
    .sort((a, b) => (b.lengthSeconds ?? 0) - (a.lengthSeconds ?? 0) || byTitleThenId(a, b));
  if (candidates.length === 0) return null;
  const whole = Number.isFinite(attempt) ? Math.floor(attempt) : 0;
  const index = ((whole % candidates.length) + candidates.length) % candidates.length;
  return { video: candidates[index], index, of: candidates.length };
}

/**
 * Which of genre, format, upload date and channel at least one of `videos` has (a channel counts when the video
 * has a channel name or a channel id). Every video in the list counts, whatever its hidden, watched or unavailable
 * flag; an empty list has none of them. The browse view hides the controls for a field no video has (M2
 * decision 1 a): the genre and format chips and groupings, the two upload-date sorts, grouping by channel.
 */
export function presentFields(videos: Video[]): PresentFields {
  return {
    genre: videos.some((video) => video.genre !== undefined),
    format: videos.some((video) => video.format !== undefined),
    uploadedAt: videos.some((video) => video.uploadedAt !== undefined),
    channel: videos.some((video) => video.channelName !== undefined || video.channelId !== undefined),
  };
}

const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

/**
 * Text order a person expects: ignoring case and accents, digits by value ("Part 2" before "Part 10"). Strings the
 * collator calls equal fall back to plain code-unit order, so the order is total and the same on every run.
 */
function compareText(a: string, b: string): number {
  return collator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
}

/** `compare` when both values are there; otherwise the missing one goes after, and two missing ones tie. */
function missingLast<T>(a: T | undefined, b: T | undefined, compare: (x: T, y: T) => number): number {
  if (a === undefined) return b === undefined ? 0 : 1;
  if (b === undefined) return -1;
  return compare(a, b);
}

/** Each channel key's name as shown on its video with the latest `firstSeenAt` (ties by id), whatever the input order. */
function latestChannelNames(videos: Video[]): Map<string, string> {
  const latest = new Map<string, Video>();
  for (const video of videos) {
    const key = channelKey(video);
    const seen = latest.get(key);
    if (!seen || video.firstSeenAt > seen.firstSeenAt || (video.firstSeenAt === seen.firstSeenAt && video.id > seen.id)) {
      latest.set(key, video);
    }
  }
  return new Map([...latest].map(([key, video]) => [key, video.channelName ?? MISSING_LABELS.channel]));
}

/** Lowest `position` first; a video without one comes after those with one. */
function byPosition(a: Video, b: Video): number {
  return missingLast(a.position, b.position, (x, y) => x - y);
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
      return video.genre ? { key: video.genre, label: video.genre } : missingSection(group);
    case "format":
      return video.format ? { key: video.format, label: video.format } : missingSection(group);
    case "channel": {
      const key = channelKey(video);
      if (key === MISSING_KEY) return missingSection(group);
      return { key, label: channelLabels.get(key) ?? video.channelName ?? MISSING_LABELS.channel };
    }
    case "length": {
      if (video.lengthSeconds === undefined) return missingSection(group);
      const bucket = lengthBucket(video.lengthSeconds);
      return { key: bucket, label: LENGTH_BUCKET_LABELS[bucket] };
    }
  }
}

function missingSection(group: Exclude<GroupKey, "none">): { key: string; label: string } {
  return { key: MISSING_KEY, label: MISSING_LABELS[group] };
}
