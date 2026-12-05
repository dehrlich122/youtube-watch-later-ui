// The YouTube Data API client: video ids in, `YouTubeDetails` out (M3-3 builds the body).
//
// Limits it was sized against, read on 2026-12-05:
// - developers.google.com/youtube/v3/docs/videos/list: `id` takes "a comma-separated list of YouTube video IDs (up
//   to 50 IDs per request)"; "Invalid or inaccessible video IDs are omitted from items".
// - developers.google.com/youtube/v3/determine_quota_cost: `videos.list` costs 1 unit, whatever the parts.
// - developers.google.com/youtube/v3/getting-started: a project's default quota is "10,000 units per day combined"
//   for endpoints other than search.list and videos.insert. So quota allows 500,000 videos a day: never the limit.
// - developers.cloudflare.com/workers/platform/limits: 50 subrequests per request on the free plan (KV calls
//   included), at most six open at once; 10 ms of CPU per request.
// What limits a pass is CPU, not calls: each video's response (with its description) is about 1.2 KB of JSON to
// parse, and the pass also parses and writes the list (about 4 ms at 5,000 videos, `store.ts`). Ten calls of 50
// leave room for that; the subrequest budget alone would allow about 40 (50 less the pass's six KV calls and a
// margin). M3-3 may raise `YOUTUBE_CALLS_PER_PASS` only with a CPU measurement of a whole pass.
import type { YouTubeDetails } from "shared";
import { NotBuiltError } from "./errors";

/** Ids per `videos.list` call: YouTube's maximum. */
export const YOUTUBE_IDS_PER_CALL = 50;

/** `videos.list` calls per `POST /enrich` pass, sent at most six at a time (see the top of this file). */
export const YOUTUBE_CALLS_PER_PASS = 10;

/** Videos asked about per pass: a 5,000-video first import takes 10 passes. */
export const ENRICH_PASS_SIZE = YOUTUBE_IDS_PER_CALL * YOUTUBE_CALLS_PER_PASS;

/** The `part` parameter of every call. */
export const YOUTUBE_PARTS = "snippet,contentDetails,statistics,topicDetails";

/**
 * The `fields` parameter of every call (a partial response): only what `YouTubeDetails` needs, which leaves out the
 * thumbnails and the localised copy of the title and description, most of an unfiltered response.
 */
export const YOUTUBE_FIELDS =
  "items(id,snippet(publishedAt,categoryId,tags,description,defaultAudioLanguage,defaultLanguage)," +
  "contentDetails/duration,statistics/viewCount,topicDetails/topicCategories)";

/**
 * A fetch's answer.
 * - `ok: true`: `details` holds every id YouTube returned, mapped as `YouTubeDetails` describes (each id at most once,
 *   only ids that were asked about); `missing` holds every asked id YouTube returned nothing for (deleted or private),
 *   in the order asked. Together they cover every id asked about exactly once.
 * - `ok: false`: nothing is usable, even from the calls that succeeded; the pass changes nothing and answers
 *   `youtube-unavailable` with `message`. `quota` when any call answered 403 with reason "quotaExceeded" or
 *   "dailyLimitExceeded" (message: the daily quota is used up, try tomorrow); `upstream` for anything else (a network
 *   failure, any other non-200 status, or a body that is not the expected JSON). `message` is plain words for the
 *   user and never holds the key, the URL or YouTube's own error text.
 */
export type YouTubeFetch =
  | { ok: true; details: Map<string, YouTubeDetails>; missing: string[] }
  | { ok: false; failure: "quota" | "upstream"; message: string };

/** Asks YouTube about videos. One instance per request. */
export interface YouTubeClient {
  /**
   * Fetches the details of `ids` (at most `ENRICH_PASS_SIZE`, no repeats; more is a programming error and throws).
   * Sends one `GET <YOUTUBE_API_BASE>/videos?part=…&fields=…&id=<up to 50, comma-separated>&key=<YOUTUBE_API_KEY>` per
   * `YOUTUBE_IDS_PER_CALL` ids, at most six in flight, and maps each item: `publishedAt` through `toISOString()`;
   * `duration` through `parseIsoDuration` (`duration.ts`), kept only above 0; `viewCount` as a number; `language` as
   * `defaultAudioLanguage`, else `defaultLanguage`; empty `tags` and `topicCategories` left out.
   */
  fetchDetails(ids: readonly string[]): Promise<YouTubeFetch>;
}

/** Where the client sends its calls and with which key: `Env.YOUTUBE_API_BASE` and `Env.YOUTUBE_API_KEY`. */
export interface YouTubeConfig {
  apiBase: string;
  apiKey: string;
}

/** The client over `fetcher` (the global `fetch` in the Worker; a stand-in in tests). */
export function createYouTubeClient(config: YouTubeConfig, fetcher: typeof fetch): YouTubeClient {
  void config;
  void fetcher;
  return {
    async fetchDetails() {
      throw new NotBuiltError("M3-3");
    },
  };
}
