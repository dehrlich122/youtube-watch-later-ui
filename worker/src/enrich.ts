// `POST /enrich`, one enrichment pass (M3-3).
import { type EnrichResponse, isAwaitingClassification, VIDEO_DETAIL_FIELDS, type Video, type YouTubeDetails } from "shared";
import type { AccountContext } from "./deps";
import { errorResponse, jsonResponse } from "./errors";
import { ENRICH_PASS_SIZE } from "./youtube";

/**
 * `POST /enrich`: load the list; take the first `ENRICH_PASS_SIZE` videos without `enrichment`, in list order
 * (`youtube.ts`); none, answer `handled` 0 and `remaining` 0 without calling YouTube or writing anything. Else
 * `ctx.deps.youtube.fetchDetails`: a failure answers `youtube-unavailable` with its message and changes nothing.
 * Else `saveDetails` for what was found; set "found" with `VIDEO_DETAIL_FIELDS` (and `lengthSeconds` where the video
 * has none) or "not-found" with `unavailable`; `saveList`; answer `EnrichResponse`. Every answer carries
 * `awaitingClassification`, counted over the list as it stands after the pass (0 when there is no list).
 */
export async function handleEnrich(ctx: AccountContext): Promise<Response> {
  const store = await ctx.deps.openStore(ctx.email);
  const list = await store.loadList();
  const waiting = list === null ? [] : list.videos.filter((video) => video.enrichment === undefined);
  if (list === null || waiting.length === 0) return jsonResponse(response(0, 0, [], list === null ? [] : list.videos));

  const batch = waiting.slice(0, ENRICH_PASS_SIZE);
  const fetched = await ctx.deps.youtube.fetchDetails([...new Set(batch.map((video) => video.id))]);
  if (!fetched.ok) return errorResponse("youtube-unavailable", fetched.message);

  // Only an id YouTube answered for, one way or the other, is settled: a "not-found" is never asked about again.
  const missing = new Set(fetched.missing);
  const settled = new Map<string, Video>();
  const toSave = new Map<string, YouTubeDetails>();
  for (const video of batch) {
    const details = fetched.details.get(video.id);
    if (details !== undefined) {
      toSave.set(video.id, details);
      settled.set(video.id, found(video, details));
    } else if (missing.has(video.id)) {
      settled.set(video.id, { ...video, enrichment: "not-found", unavailable: true });
    }
  }
  if (settled.size === 0) return jsonResponse(response(0, waiting.length, [], list.videos));

  // The details first, so a list never says "found" for a video whose details were not kept.
  await store.saveDetails(toSave);
  const videos = list.videos.map((video) => (video.enrichment === undefined ? (settled.get(video.id) ?? video) : video));
  await store.saveList({ ...list, videos });
  const changed = videos.filter((video, index) => video !== list.videos[index]);
  return jsonResponse(response(changed.length, waiting.length - changed.length, changed, videos));
}

/** The answer for a pass that changed `videos`; `list` is the whole list as it now stands, for the labelling count. */
function response(handled: number, remaining: number, videos: Video[], list: readonly Video[]): EnrichResponse {
  return { handled, remaining, videos, awaitingClassification: list.filter(isAwaitingClassification).length };
}

/** `video` as "found": `VIDEO_DETAIL_FIELDS` from YouTube, and its length only where the import gave none. */
function found(video: Video, details: YouTubeDetails): Video {
  const next: Video = { ...video, enrichment: "found" };
  for (const field of VIDEO_DETAIL_FIELDS) {
    const value = details[field];
    if (value === undefined) delete next[field];
    else Object.assign(next, { [field]: value });
  }
  if (next.lengthSeconds === undefined && details.lengthSeconds !== undefined) next.lengthSeconds = details.lengthSeconds;
  return next;
}
