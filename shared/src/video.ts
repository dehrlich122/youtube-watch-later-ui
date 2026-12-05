// The video record that the bookmarklet, the Worker and the site all read (docs/PLAN.md).
// Plain types, constant lists and one pure predicate: this module is imported by all three workspaces, so it may use
// neither DOM, Node nor Workers APIs.

/**
 * The genre list, drawn from the owner's real Watch Later list at M4's QA1 (docs/QA.md, QA-006), "Other" last.
 * Changing it means raising `LABELS_VERSION`, so that every video labelled against the old list is labelled again.
 */
export const GENRES = [
  "Productivity & Planning",
  "Psychology & Mental Health",
  "Philosophy",
  "Mindset & Manifestation",
  "German Learning",
  "Daily Life & Vlogs",
  "Travel & Places",
  "Cities & Urban Planning",
  "History",
  "Art, Books & Culture",
  "Painting & Drawing",
  "Food & Cooking",
  "Health & Fitness",
  "Money & Finance",
  "Math & Data",
  "Tech & Apps",
  "Comedy",
  "News & Society",
  "Music & Relaxation",
  "Film & TV",
  "Kids",
  "Other",
] as const;
export type Genre = (typeof GENRES)[number];

/** What kind of video it is, independent of its subject. */
export const FORMATS = [
  "Tutorial",
  "Explainer",
  "Essay",
  "Documentary",
  "Podcast & Interview",
  "Lecture & Talk",
  "Review",
  "Vlog",
  "News",
  "Music",
  "Other",
] as const;
export type Format = (typeof FORMATS)[number];

/** How much attention a video asks for: Light plays in the background, Deep needs full focus. */
export const ENERGY_LEVELS = ["Light", "Medium", "Deep"] as const;
export type Energy = (typeof ENERGY_LEVELS)[number];

/**
 * One video in the Watch Later backlog: a sample video, or a real one imported by the bookmarklet (M2) and later
 * classified by the Worker (M4). One record type for both; what an import cannot supply is optional.
 *
 * An absent value is always an absent property, never `null` (as in `ExportPayload`). The fields marked
 * "absent until classified" are filled by the Worker in M4; an imported video has none of them yet.
 *
 * Dates are UTC timestamps in the form `Date.prototype.toISOString()` gives (`2024-03-05T14:12:00.000Z`), so
 * they compare correctly as plain strings.
 */
export interface Video {
  /** The YouTube video id. */
  id: string;
  title: string;
  /** Absent when YouTube shows no channel for the video (one real row had none: an auto-generated or music item). */
  channelName?: string;
  /** The YouTube `UC…` channel id; stable when a channel renames itself. Absent when the page did not give one. */
  channelId?: string;
  /** Length in whole seconds, above zero. Absent when YouTube shows no length (a live stream or upcoming premiere). */
  lengthSeconds?: number;
  /** When the video was published on YouTube. Absent until YouTube's details are fetched (`YouTubeDetails`, M3). */
  uploadedAt?: string;
  /** When the app first saw the video in Watch Later; YouTube does not say when it was saved. */
  firstSeenAt: string;
  /** Absent until classified. */
  genre?: Genre;
  /** A few short free-text topics within the genre, most specific last. May be empty. Absent until classified. */
  subTopics?: string[];
  /** Absent until classified. */
  format?: Format;
  /** Absent until classified. */
  energy?: Energy;
  /** One-line summary of what the video is about. Absent until classified. */
  summary?: string;
  /** Views when YouTube's details were fetched. Absent until then, or when YouTube does not say. */
  viewCount?: number;
  /**
   * Whether YouTube's details have been fetched (M3): "found" when `videos.list` returned the video, "not-found" when
   * it returned nothing (deleted or private since it was saved; the Worker then also sets `unavailable`). Absent means
   * still waiting: on every M2 list, the sample, and a video just imported. The Worker fetches a video once, so it
   * asks YouTube only about videos without this field; a pass that fails leaves it absent, to be tried again.
   * A single field rather than a flag beside `unavailable` because an import rewrites `unavailable` from the page
   * (`IMPORTED_FIELDS`) and keeps every other field, so this one survives the next import.
   */
  enrichment?: "found" | "not-found";
  /**
   * Whether the Worker has labelled the video (M4): "done" when the labeller answered for it with labels on the lists
   * (`genre`, `subTopics`, `format`, `energy` and `summary` are then set), "failed" when a call that answered left it
   * out or gave it a label off the lists, or when the labeller's answer was unusable twice in a row for the call it
   * was in (the labels stay absent and it is never sent again, so a pass always makes
   * progress, as "not-found" does for details). Absent means waiting, or never to be sent: only a video with
   * `enrichment` "found", not classified under the current `LABELS_VERSION` and not `unavailable` waits (`isAwaitingClassification`); one YouTube
   * does not know, or that is unavailable, is never sent. A call that does not answer at all (the labeller busy, or a per-minute or daily limit reached) sets
   * neither value: the videos stay waiting for a later pass, because that is not a failure of the videos. A video is
   * labelled once per `LABELS_VERSION` (`labelsVersion`); like `enrichment`, the field survives every later import.
   */
  classification?: "done" | "failed";
  /**
   * The `LABELS_VERSION` that `classification` was given under, written with it. Absent means 1 (the first genre
   * list), so a video labelled before the version existed counts as labelled under an older list and waits again
   * (`isAwaitingClassification`, QA-006). Absent while `classification` is absent.
   */
  labelsVersion?: number;
  /** Place in Watch Later, from 1, as of the last import. Absent on sample data. */
  position?: number;
  /** A private or deleted video still on Watch Later: kept, but left out of every view. Absent means available. */
  unavailable?: boolean;
  /** Marked watched in this app (it cannot remove videos from Watch Later itself). */
  watched: boolean;
  /** Hidden by the user: views leave it out entirely. */
  hidden: boolean;
}

/**
 * A `Video` with every optional field present, as the sample's are and as a video is once the Worker has classified
 * it. Not a second record: the same shape, narrowed, for code and tests that rely on the fields being there.
 * (`position` and `unavailable` stay optional: they come from an import, not from classification.)
 */
export type ClassifiedVideo = Video &
  Required<
    Pick<
      Video,
      | "channelName"
      | "channelId"
      | "lengthSeconds"
      | "uploadedAt"
      | "genre"
      | "subTopics"
      | "format"
      | "energy"
      | "summary"
      | "viewCount"
    >
  >;

/**
 * The version of the label lists (`GENRES`, `FORMATS`, `ENERGY_LEVELS`) and of the instruction that goes with them.
 * Raised when a list changes, so that labels given against the old one no longer count: 2 is QA-006's genre list.
 */
export const LABELS_VERSION = 2;

/**
 * Whether `video` has a `classification` ("done" or "failed") given under the current `LABELS_VERSION` (or a later
 * one). A video classified under an older version counts as unlabelled: the app shows none of its labels, its
 * description is kept for the new label, and it waits again (`isAwaitingClassification`).
 */
export function isClassifiedUnderCurrentList(video: Video): boolean {
  return video.classification !== undefined && (video.labelsVersion ?? 1) >= LABELS_VERSION;
}

/**
 * Whether `video` waits for labels (M4): YouTube found it (`enrichment` "found"), it has no `classification` under
 * the current `LABELS_VERSION` (none at all, or one given against an older list, QA-006), and it is not
 * `unavailable`. A private or deleted video still on Watch Later is left out of every view, so it is not worth a
 * label; it waits again if an import brings it back (an import rewrites `unavailable` from the page).
 * The one rule for the Worker's pass, its counts (`awaitingClassification`) and the app.
 */
export function isAwaitingClassification(video: Video): boolean {
  return video.enrichment === "found" && !isClassifiedUnderCurrentList(video) && video.unavailable !== true;
}

/** Everything the app knows about one person's backlog. */
export interface Library {
  /** The videos on Watch Later as of the last import (or the sample), in list order. */
  videos: Video[];
  /** When the library last changed, in the same form as the dates in `Video`. */
  updatedAt: string;
  /**
   * Videos that were imported once and are no longer on Watch Later (M2 decision 4 a): stored but never shown, so
   * M3 does not classify a video twice and a video that comes back keeps its `firstSeenAt`. Absent means empty.
   */
  archive?: Video[];
  /** When the list was last imported. Absent for a library that has never been imported (the sample). */
  lastImportedAt?: string;
}
