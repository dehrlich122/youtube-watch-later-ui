// The filters that are switched on, as the chips of the row under the search box. Pure: no React.
import type { Video } from "shared";
import { genreColorVar } from "./genreColor";
import { channelKey, type Filters, LENGTH_BUCKET_LABELS, MISSING_KEY, MISSING_LABELS } from "./library";

export interface ActiveFilter {
  /** Stable React key, e.g. "genre:History", "channel:UC123", "watched". */
  key: string;
  /** What the chip says. */
  label: string;
  /** The accessible name of its remove button. */
  removeLabel: string;
  /** A genre's colour variable, for the dot. */
  colorVar?: string;
  /** The patch that switches just this one off. */
  remove: Partial<Filters>;
}

/**
 * One entry per choice that narrows the list, in the address bar's order: genres, lengths, formats, channels (each
 * in the order chosen), then watched, then hidden. Search text is not one: the search box shows it.
 */
export function activeFilters(filters: Filters, videos: Video[]): ActiveFilter[] {
  const out: ActiveFilter[] = [];
  for (const genre of filters.genres) {
    out.push({
      key: `genre:${genre}`,
      label: genre,
      removeLabel: `Remove filter ${genre}`,
      colorVar: genreColorVar(genre),
      remove: { genres: filters.genres.filter((g) => g !== genre) },
    });
  }
  for (const bucket of filters.lengths) {
    const label = LENGTH_BUCKET_LABELS[bucket];
    out.push({
      key: `length:${bucket}`,
      label,
      removeLabel: `Remove filter ${label}`,
      remove: { lengths: filters.lengths.filter((b) => b !== bucket) },
    });
  }
  for (const format of filters.formats) {
    out.push({
      key: `format:${format}`,
      label: format,
      removeLabel: `Remove filter ${format}`,
      remove: { formats: filters.formats.filter((f) => f !== format) },
    });
  }
  for (const id of filters.channelIds) {
    const name = videos.find((video) => channelKey(video) === id)?.channelName ?? (id === MISSING_KEY ? MISSING_LABELS.channel : id);
    out.push({
      key: `channel:${id}`,
      label: `Channel: ${name}`,
      removeLabel: `Remove channel filter ${name}`,
      remove: { channelIds: filters.channelIds.filter((c) => c !== id) },
    });
  }
  if (filters.showWatched) {
    out.push({ key: "watched", label: "Watched shown", removeLabel: "Remove filter Watched shown", remove: { showWatched: false } });
  }
  if (filters.showHidden) {
    out.push({ key: "hidden", label: "Hidden shown", removeLabel: "Remove filter Hidden shown", remove: { showHidden: false } });
  }
  return out;
}
