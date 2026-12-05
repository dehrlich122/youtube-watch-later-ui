// Everything the user has chosen on the browse view, kept in the address bar so a view can be bookmarked and
// survives a reload (M1 spec, "Decided without the owner").
import { FORMATS, GENRES } from "shared";
import { type Filters, GROUP_KEYS, type GroupKey, LENGTH_BUCKETS, SORT_KEYS, type SortKey } from "./library";

export interface ViewState extends Filters {
  group: GroupKey;
  sort: SortKey;
  /** The "I have N minutes" picker's N, or null while the picker is not in use. */
  minutes: number | null;
}

/** The view a first visit shows: everything, grouped by genre (as in the M1 spec's sketch), newest saved first. */
export const DEFAULT_VIEW_STATE: ViewState = {
  genres: [],
  lengths: [],
  formats: [],
  channelIds: [],
  search: "",
  showWatched: false,
  showHidden: false,
  group: "genre",
  sort: "saved-newest",
  minutes: null,
};

/**
 * The state as a query string without the leading "?", for `history.replaceState`. Fields equal to their default
 * are left out, so the default state encodes to "". Parameters, in this order: `genre`, `length`, `format`,
 * `channel` (each repeated once per choice, in the order chosen), `q` (the search text), `watched=show`, `hidden=show`,
 * `group`, `sort`, `minutes`. Values are encoded as `URLSearchParams` does.
 */
export function encodeViewState(state: ViewState): string {
  const params = new URLSearchParams();
  for (const genre of state.genres) params.append("genre", genre);
  for (const length of state.lengths) params.append("length", length);
  for (const format of state.formats) params.append("format", format);
  for (const channelId of state.channelIds) params.append("channel", channelId);
  if (state.search !== DEFAULT_VIEW_STATE.search) params.set("q", state.search);
  if (state.showWatched) params.set("watched", "show");
  if (state.showHidden) params.set("hidden", "show");
  if (state.group !== DEFAULT_VIEW_STATE.group) params.set("group", state.group);
  if (state.sort !== DEFAULT_VIEW_STATE.sort) params.set("sort", state.sort);
  if (state.minutes !== null) params.set("minutes", String(state.minutes));
  return params.toString();
}

/**
 * The state a query string describes, with or without its leading "?". Anything missing, unknown or invalid
 * (a genre not in the list, a sort key that does not exist, minutes that are not a whole number above zero)
 * falls back to the default for that field; repeated choices are kept once. Never throws, so a hand-edited or
 * old link still opens. For any valid state `s`, `decodeViewState(encodeViewState(s))` equals `s`.
 */
export function decodeViewState(query: string): ViewState {
  const params = new URLSearchParams(query);
  const minutes = Number(params.get("minutes"));
  return {
    genres: choices(params, "genre", GENRES),
    lengths: choices(params, "length", LENGTH_BUCKETS),
    formats: choices(params, "format", FORMATS),
    channelIds: [...new Set(params.getAll("channel").filter((id) => id !== ""))],
    search: params.get("q") ?? DEFAULT_VIEW_STATE.search,
    showWatched: params.get("watched") === "show",
    showHidden: params.get("hidden") === "show",
    group: oneOf(params.get("group"), GROUP_KEYS) ?? DEFAULT_VIEW_STATE.group,
    sort: oneOf(params.get("sort"), SORT_KEYS) ?? DEFAULT_VIEW_STATE.sort,
    minutes: /^\d+$/.test(params.get("minutes") ?? "") && isValidMinutes(minutes) ? minutes : null,
  };
}

/** True for a whole number above zero that survives a trip through the address bar (a safe integer). */
export function isValidMinutes(minutes: number): boolean {
  return Number.isSafeInteger(minutes) && minutes > 0;
}

/** The value if it is one of the allowed ones, else null. */
function oneOf<T extends string>(value: string | null, allowed: readonly T[]): T | null {
  return allowed.find((candidate) => candidate === value) ?? null;
}

/** Every valid value of a repeated parameter, once each, in the order they appear. */
function choices<T extends string>(params: URLSearchParams, name: string, allowed: readonly T[]): T[] {
  const picked: T[] = [];
  for (const value of params.getAll(name)) {
    const choice = oneOf(value, allowed);
    if (choice !== null && !picked.includes(choice)) picked.push(choice);
  }
  return picked;
}
