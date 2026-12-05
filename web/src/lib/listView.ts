// What the browse view offers for one list, given which fields its videos have (`presentFields`, M2 decision 1 a):
// a list that came from the bookmarklet has no genre, format or upload date, so the controls for them are left
// out, and a view state that names one of them (an old address, a shared link) falls back instead of showing
// nothing. Pure functions; the address bar keeps what the person chose, only what is shown changes.
import { GROUP_KEYS, type GroupKey, type PresentFields, SORT_KEYS, type SortKey } from "./library";
import type { ViewState } from "./viewState";

/** The grouping a list opens with: by genre when some video has one, else by channel when some video has one, else none. */
export function defaultGroup(present: PresentFields): GroupKey {
  if (present.genre) return "genre";
  return present.channel ? "channel" : "none";
}

/** The groupings worth offering: genre, format and channel only when some video has that field. */
export function availableGroups(present: PresentFields): GroupKey[] {
  const offered: Record<GroupKey, boolean> = {
    none: true,
    length: true,
    genre: present.genre,
    format: present.format,
    channel: present.channel,
  };
  return GROUP_KEYS.filter((key) => offered[key]);
}

/** The sort orders worth offering: the two upload-date sorts only when some video has an upload date. */
export function availableSorts(present: PresentFields): SortKey[] {
  return SORT_KEYS.filter((key) => present.uploadedAt || !key.startsWith("uploaded-"));
}

/**
 * The view state as this list can honour it. A genre or format filter the list has no field for is ignored; a
 * grouping it cannot offer becomes `defaultGroup`; an upload-date sort becomes "Newest saved". Everything else
 * passes through, and the input is not changed.
 */
export function resolveViewState(state: ViewState, present: PresentFields): ViewState {
  return {
    ...state,
    genres: present.genre ? state.genres : [],
    formats: present.format ? state.formats : [],
    group: availableGroups(present).includes(state.group) ? state.group : defaultGroup(present),
    sort: availableSorts(present).includes(state.sort) ? state.sort : "saved-newest",
  };
}

/** The quiet line that says why genre or format controls are missing, or null when neither is. */
export function missingFieldsNote(present: PresentFields): string | null {
  if (!present.genre && !present.format) return "Genres and formats appear here once your videos are labelled.";
  if (!present.genre) return "Genres appear here once your videos are labelled.";
  if (!present.format) return "Formats appear here once your videos are labelled.";
  return null;
}
