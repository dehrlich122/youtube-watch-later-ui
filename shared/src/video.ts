// The video record that the bookmarklet, the Worker and the site all read (docs/PLAN.md).
// Plain types and constant lists only: this module is imported by all three workspaces, so it may use
// neither DOM, Node nor Workers APIs.

/** The fixed genre list used for the sample data (M1 spec, decision 4). The real list is decided in M3. */
export const GENRES = [
  "Science & Nature",
  "Technology",
  "History",
  "Politics & Society",
  "Business & Finance",
  "Arts & Design",
  "Music",
  "Film & TV",
  "Gaming",
  "Comedy",
  "Food & Cooking",
  "Health & Fitness",
  "Travel",
  "DIY & Crafts",
  "Home & Garden",
  "How-to",
  "Personal Development",
  "Sports",
  "News",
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
 * One video in the Watch Later backlog.
 *
 * Dates are UTC timestamps in the form `Date.prototype.toISOString()` gives (`2024-03-05T14:12:00.000Z`), so
 * they compare correctly as plain strings.
 */
export interface Video {
  /** The YouTube video id. */
  id: string;
  title: string;
  channelName: string;
  /** The YouTube channel id; stable when a channel renames itself. */
  channelId: string;
  /** Length in whole seconds, always above zero. */
  lengthSeconds: number;
  /** When the video was published on YouTube. */
  uploadedAt: string;
  /** When the app first saw the video in Watch Later; YouTube does not say when it was saved. */
  firstSeenAt: string;
  genre: Genre;
  /** A few short free-text topics within the genre, most specific last. May be empty. */
  subTopics: string[];
  format: Format;
  energy: Energy;
  /** One-line summary of what the video is about. */
  summary: string;
  viewCount: number;
  /** Marked watched in this app (it cannot remove videos from Watch Later itself). */
  watched: boolean;
  /** Hidden by the user: views leave it out entirely. */
  hidden: boolean;
}

/** Everything the app knows about one person's backlog. */
export interface Library {
  videos: Video[];
  /** When the library last changed, in the same form as the dates in `Video`. */
  updatedAt: string;
}
