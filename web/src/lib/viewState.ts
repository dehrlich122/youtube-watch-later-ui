// Everything the user has chosen on the browse view, kept in the address bar so a view can be bookmarked and
// survives a reload (M1 spec, "Decided without the owner"). Bodies are stubs until M1-1.
import type { Filters, GroupKey, SortKey } from "./library";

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
  hideWatched: false,
  group: "genre",
  sort: "saved-newest",
  minutes: null,
};

/**
 * The state as a query string without the leading "?", for `history.replaceState`. Fields equal to their default
 * are left out, so the default state encodes to "". Parameters, in this order: `genre`, `length`, `format`,
 * `channel` (each repeated once per choice, in the order chosen), `q` (the search text), `watched=hide`,
 * `group`, `sort`, `minutes`. Values are encoded as `URLSearchParams` does.
 */
export function encodeViewState(state: ViewState): string {
  throw new Error(`not implemented: encodeViewState(${state.sort})`);
}

/**
 * The state a query string describes, with or without its leading "?". Anything missing, unknown or invalid
 * (a genre not in the list, a sort key that does not exist, minutes that are not a whole number above zero)
 * falls back to the default for that field; repeated choices are kept once. Never throws, so a hand-edited or
 * old link still opens. For any valid state `s`, `decodeViewState(encodeViewState(s))` equals `s`.
 */
export function decodeViewState(query: string): ViewState {
  throw new Error(`not implemented: decodeViewState(${query})`);
}
