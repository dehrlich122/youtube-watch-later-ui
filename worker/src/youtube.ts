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
import { parseIsoDuration } from "./duration";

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

/** Calls in flight at once: the Workers limit on open connections (see the top of this file). */
const MAX_IN_FLIGHT = 6;

/** The plain words a failure carries; the same as `youtubeFake.ts`'s. Never the key, the URL or YouTube's own text. */
const QUOTA_MESSAGE = "YouTube's daily limit for this app is used up. Please try again tomorrow.";
const UPSTREAM_MESSAGE = "YouTube could not be reached. Please try again later.";

/** The `error.errors[].reason` values YouTube uses when the daily quota is gone. */
const QUOTA_REASONS = ["quotaExceeded", "dailyLimitExceeded"];

/** What one `videos.list` call came to: its items, or how it failed. */
type CallResult = { ok: true; items: unknown[] } | { ok: false; failure: "quota" | "upstream" };

/** The client over `fetcher` (the global `fetch` in the Worker; a stand-in in tests). */
export function createYouTubeClient(config: YouTubeConfig, fetcher: typeof fetch): YouTubeClient {
  const base = config.apiBase.replace(/\/+$/, "");

  async function callOnce(ids: readonly string[]): Promise<CallResult> {
    const url = new URL(`${base}/videos`);
    url.searchParams.set("part", YOUTUBE_PARTS);
    url.searchParams.set("fields", YOUTUBE_FIELDS);
    url.searchParams.set("id", ids.join(","));
    url.searchParams.set("key", config.apiKey);
    let response: Response;
    try {
      response = await fetcher(url.toString());
    } catch {
      return { ok: false, failure: "upstream" };
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return { ok: false, failure: "upstream" };
    }
    if (response.status === 403) return { ok: false, failure: isQuotaBody(body) ? "quota" : "upstream" };
    if (response.status !== 200 || !isRecord(body)) return { ok: false, failure: "upstream" };
    // A partial response with nothing to give may leave `items` out altogether.
    if (body.items === undefined) return { ok: true, items: [] };
    return Array.isArray(body.items) ? { ok: true, items: body.items } : { ok: false, failure: "upstream" };
  }

  return {
    async fetchDetails(ids) {
      if (ids.length > ENRICH_PASS_SIZE) throw new Error(`fetchDetails: ${ids.length} ids, at most ${ENRICH_PASS_SIZE}`);
      if (new Set(ids).size !== ids.length) throw new Error("fetchDetails: an id is repeated");
      const groups: string[][] = [];
      for (let i = 0; i < ids.length; i += YOUTUBE_IDS_PER_CALL) groups.push(ids.slice(i, i + YOUTUBE_IDS_PER_CALL));
      // Every call is let finish, so a quota answer anywhere wins over an earlier failure of another kind.
      const results = await runLimited(
        groups.map((group) => () => callOnce(group)),
        MAX_IN_FLIGHT,
      );
      const failures = results.flatMap((result) => (result.ok ? [] : [result.failure]));
      if (failures.includes("quota")) return { ok: false, failure: "quota", message: QUOTA_MESSAGE };
      if (failures.length > 0) return { ok: false, failure: "upstream", message: UPSTREAM_MESSAGE };

      const asked = new Set(ids);
      const details = new Map<string, YouTubeDetails>();
      for (const result of results) {
        for (const item of result.ok ? result.items : []) {
          const mapped = mapItem(item);
          if (mapped === null) return { ok: false, failure: "upstream", message: UPSTREAM_MESSAGE };
          if (asked.has(mapped.id) && !details.has(mapped.id)) details.set(mapped.id, mapped.details);
        }
      }
      return { ok: true, details, missing: ids.filter((id) => !details.has(id)) };
    },
  };
}

/** Runs the tasks (which never reject), at most `limit` at a time; results in the tasks' order. */
async function runLimited<T>(tasks: readonly (() => Promise<T>)[], limit: number): Promise<T[]> {
  const results = new Array<T>(tasks.length);
  let next = 0;
  async function lane(): Promise<void> {
    while (next < tasks.length) {
      const index = next++;
      results[index] = await tasks[index]();
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, lane));
  return results;
}

/** YouTube's error body for a 403: `{ error: { errors: [{ reason }] } }`. True for a quota reason. */
function isQuotaBody(body: unknown): boolean {
  if (!isRecord(body) || !isRecord(body.error) || !Array.isArray(body.error.errors)) return false;
  return body.error.errors.some((entry) => isRecord(entry) && QUOTA_REASONS.includes(String(entry.reason)));
}

/**
 * One `items` entry as `YouTubeDetails`, or null when it lacks an id or a usable `publishedAt` (the body is then not
 * what was asked for). A missing `categoryId` or `description` becomes the empty string rather than failing the pass.
 */
function mapItem(item: unknown): { id: string; details: YouTubeDetails } | null {
  if (!isRecord(item) || typeof item.id !== "string" || !isRecord(item.snippet)) return null;
  const snippet = item.snippet;
  const published = typeof snippet.publishedAt === "string" ? new Date(snippet.publishedAt) : null;
  if (published === null || Number.isNaN(published.getTime())) return null;
  const details: YouTubeDetails = {
    uploadedAt: published.toISOString(),
    categoryId: typeof snippet.categoryId === "string" ? snippet.categoryId : "",
    description: typeof snippet.description === "string" ? snippet.description : "",
  };
  const duration = isRecord(item.contentDetails) ? item.contentDetails.duration : undefined;
  const seconds = typeof duration === "string" ? parseIsoDuration(duration) : null;
  if (seconds !== null && seconds > 0) details.lengthSeconds = seconds;
  const tags = strings(snippet.tags);
  if (tags.length > 0) details.tags = tags;
  const count = isRecord(item.statistics) ? item.statistics.viewCount : undefined;
  const views = typeof count === "number" || (typeof count === "string" && count.trim() !== "") ? Number(count) : Number.NaN;
  if (Number.isFinite(views)) details.viewCount = views;
  const language = [snippet.defaultAudioLanguage, snippet.defaultLanguage].find(
    (value): value is string => typeof value === "string" && value !== "",
  );
  if (language !== undefined) details.language = language;
  const topics = isRecord(item.topicDetails) ? strings(item.topicDetails.topicCategories) : [];
  if (topics.length > 0) details.topicCategories = topics;
  return { id: item.id, details };
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
