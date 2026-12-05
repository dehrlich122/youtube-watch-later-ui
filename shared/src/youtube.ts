// What YouTube adds to a video (M3): the fields docs/PLAN.md lists for enrichment, as the Worker keeps them, and
// where each one goes. Plain types and constants only: no DOM, Node or Workers APIs, and no key or secret name.
import type { LoggedVideo } from "./importLog";
import type { Video } from "./video";

/**
 * One video's details from YouTube Data API `videos.list` (parts `snippet`, `contentDetails`, `statistics`,
 * `topicDetails`), as the Worker stores them beside the account's library, one record per video id. Fetched once
 * per video (see `Video.enrichment`). Thumbnails are not stored: the app derives them from the video id.
 *
 * Where each field goes:
 * - onto `Video`, and so to the browser: `uploadedAt` and `viewCount` (`VIDEO_DETAIL_FIELDS`), and `lengthSeconds`
 *   only when the import gave the video none. An import takes the length from the page (`IMPORTED_FIELDS`), so a
 *   length that came from YouTube is removed by the next import whose row has none; the Worker puts it back from
 *   these stored details after each merge, and it is then not a change the import made.
 * - into the import log (`LoggedVideo` already declares them): `LOGGED_DETAIL_FIELDS`, which is everything here
 *   but `description` (too long to repeat in every download) and `lengthSeconds` (the log keeps the page's).
 * - kept only on the Worker, for M4's classification: `description`, `tags`, `categoryId`, `topicCategories` and
 *   `language` (the last four reach the owner only through the log download).
 *
 * An absent value is an absent property, never `null`; dates are as `Date.prototype.toISOString()` gives them.
 */
export interface YouTubeDetails {
  /** `snippet.publishedAt`, normalised to `toISOString()` form. */
  uploadedAt: string;
  /** `contentDetails.duration` in whole seconds. Absent when YouTube gives none above 0 (a live stream or premiere). */
  lengthSeconds?: number;
  /** `snippet.categoryId`, YouTube's own category, e.g. "27". */
  categoryId: string;
  /** `snippet.tags`, the uploader's tags. Absent when there are none. */
  tags?: string[];
  /** `snippet.description`; may be empty. */
  description: string;
  /** `statistics.viewCount` as a number. Absent when YouTube does not give it. */
  viewCount?: number;
  /** `snippet.defaultAudioLanguage`, else `snippet.defaultLanguage`, e.g. "en". Absent when YouTube gives neither. */
  language?: string;
  /** `topicDetails.topicCategories`, the Wikipedia URLs YouTube gives. Absent when there are none. */
  topicCategories?: string[];
}

/** The details copied onto `Video` (and so sent to the browser) for every video YouTube returned. */
export const VIDEO_DETAIL_FIELDS = ["uploadedAt", "viewCount"] as const satisfies readonly (keyof YouTubeDetails &
  keyof Video)[];

/**
 * The details the import log records on each `LoggedVideo` it returns from `GET /log`, filled in from the stored
 * details wherever they are known (a logged video imported before its details were fetched gains them).
 */
export const LOGGED_DETAIL_FIELDS = [
  "uploadedAt",
  "categoryId",
  "tags",
  "topicCategories",
  "language",
  "viewCount",
] as const satisfies readonly (keyof YouTubeDetails & keyof LoggedVideo)[];
