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

function without<T>(list: readonly T[], item: T): T[] {
  return list.filter((x) => x !== item);
}

/** One chip; the remove button's name is "Remove filter <label>" unless the caller gives its own. */
function entry(key: string, label: string, remove: Partial<Filters>, extra: { removeLabel?: string; colorVar?: string } = {}): ActiveFilter {
  return { key, label, removeLabel: extra.removeLabel ?? `Remove filter ${label}`, remove, ...(extra.colorVar ? { colorVar: extra.colorVar } : {}) };
}

/**
 * One entry per choice that narrows the list, in the address bar's order: genres, lengths, formats, channels (each
 * in the order chosen), then watched, then hidden. Search text is not one: the search box shows it.
 */
export function activeFilters(filters: Filters, videos: Video[]): ActiveFilter[] {
  const out: ActiveFilter[] = [
    ...filters.genres.map((genre) => entry(`genre:${genre}`, genre, { genres: without(filters.genres, genre) }, { colorVar: genreColorVar(genre) })),
    ...filters.lengths.map((bucket) => entry(`length:${bucket}`, LENGTH_BUCKET_LABELS[bucket], { lengths: without(filters.lengths, bucket) })),
    ...filters.formats.map((format) => entry(`format:${format}`, format, { formats: without(filters.formats, format) })),
    ...filters.channelIds.map((id) => {
      const name = videos.find((video) => channelKey(video) === id)?.channelName ?? (id === MISSING_KEY ? MISSING_LABELS.channel : id);
      return entry(`channel:${id}`, `Channel: ${name}`, { channelIds: without(filters.channelIds, id) }, { removeLabel: `Remove channel filter ${name}` });
    }),
  ];
  if (filters.showWatched) out.push(entry("watched", "Watched shown", { showWatched: false }));
  if (filters.showHidden) out.push(entry("hidden", "Hidden shown", { showHidden: false }));
  return out;
}
