// `POST /classify`, one labelling pass (M4-3). The shapes are in shared/src/api.ts (`ClassifyResponse`), the labeller's
// in worker/src/labeller.ts.
import { type ClassifyNext, type ClassifyResponse, isAwaitingClassification, LABELS_VERSION, type Video } from "shared";
import type { AccountContext } from "./deps";
import { errorResponse, jsonResponse } from "./errors";
import { categoryName, type LabelInput, type Labeller, type LabelResult, VIDEOS_PER_LABEL_CALL, type VideoLabels } from "./labeller";
import type { StoredDetails } from "./store";

/**
 * `POST /classify`: load the list; take the first `VIDEOS_PER_LABEL_CALL` videos waiting for labels
 * (`isAwaitingClassification`), in list order, each id once; none (or no list), answer `finished` without calling the
 * labeller or writing. Else one `labeller.label` call (a second with the same videos after an `unusable` answer). No
 * answer (`busy`, `minute-limit`, `daily-limit`, `refused`) changes nothing and is answered as `ClassifyResponse.next`
 * or the error `labelling-unavailable`. Otherwise the list is loaded again, because the call takes seconds and an import
 * may have changed it, and the result is applied to the videos still waiting in that fresh list before it is saved:
 * "done" with the labels, or "failed" for a video the labeller left out (all of them after a second `unusable`). When
 * that settles nothing (another device got there first), the answer is `handled` 0 with the batch's videos as they
 * now stand on the fresh list, and nothing is written.
 * KV: 6 reads (list and marks, details, descriptions, list and marks again) and 1 write.
 */
export async function handleClassify(ctx: AccountContext): Promise<Response> {
  const store = await ctx.deps.openStore(ctx.email);
  const list = await store.loadList();
  const batch = waitingBatch(list === null ? [] : list.videos);
  if (batch.length === 0) return jsonResponse(response(0, 0, [], { action: "finished" }));

  const ids = batch.map((video) => video.id);
  const [details, descriptions] = await Promise.all([store.loadDetails(ids), store.loadDescriptions(ids)]);
  const inputs = batch.map((video) => labelInput(video, details.get(video.id), descriptions.get(video.id)));
  const result = await labelWithRetry(ctx.deps.labeller, inputs);

  if (!result.ok && result.reason !== "unusable") {
    if (result.reason === "refused") {
      console.warn(`classify: the labeller refused: ${result.message}`);
      return errorResponse("labelling-unavailable");
    }
    const next: ClassifyNext =
      result.reason === "daily-limit"
        ? { action: "daily-limit" }
        : { action: "retry", reason: result.reason, afterSeconds: result.retryAfterSeconds };
    return jsonResponse(response(0, waitingCount(list?.videos ?? []), [], next));
  }

  // Two `unusable` answers in a row label nothing: every video of the batch is "failed".
  const labels = result.ok ? result.labels : new Map<string, VideoLabels>();
  const fresh = await store.loadList();
  if (fresh === null) return jsonResponse(response(0, 0, [], { action: "finished" }));
  const batchIds = new Set(ids);
  const videos = applyResult(fresh.videos, batchIds, labels);
  const changed = videos.filter((video, index) => video !== fresh.videos[index]);
  if (changed.length > 0) await store.saveList({ ...fresh, videos });
  const remaining = waitingCount(videos);
  // Nothing left to settle: another device labelled (or an import removed) the batch meanwhile. Hand back the batch's
  // videos as they stand, so this device shows the other one's labels; no write.
  const reported = changed.length > 0 ? changed : videos.filter((video) => batchIds.has(video.id));
  return jsonResponse(response(changed.length, remaining, reported, { action: remaining > 0 ? "more" : "finished" }));
}

const LABEL_FIELDS = ["genre", "subTopics", "format", "energy", "summary"] as const satisfies readonly (keyof VideoLabels)[];

function response(handled: number, remaining: number, videos: Video[], next: ClassifyNext): ClassifyResponse {
  return { handled, remaining, videos, next };
}

function waitingCount(videos: readonly Video[]): number {
  return videos.filter(isAwaitingClassification).length;
}

/** The first `VIDEOS_PER_LABEL_CALL` videos waiting for labels, in list order, each id once. */
function waitingBatch(videos: readonly Video[]): Video[] {
  const seen = new Set<string>();
  const batch: Video[] = [];
  for (const video of videos) {
    if (batch.length === VIDEOS_PER_LABEL_CALL) break;
    if (!isAwaitingClassification(video) || seen.has(video.id)) continue;
    seen.add(video.id);
    batch.push(video);
  }
  return batch;
}

/** What the labeller is given for `video`; `details` and `description` are what is stored for it, if anything. */
function labelInput(video: Video, details: StoredDetails | undefined, description: string | undefined): LabelInput {
  const input: LabelInput = { id: video.id, title: video.title, tags: details?.tags ?? [], description: description ?? "" };
  if (video.channelName !== undefined) input.channel = video.channelName;
  const category = categoryName(details?.categoryId);
  if (category !== undefined) input.category = category;
  return input;
}

/** One call, and one more with the same videos when the first answer could not be used. */
async function labelWithRetry(labeller: Labeller, inputs: readonly LabelInput[]): Promise<LabelResult> {
  const first = await labeller.label(inputs);
  return !first.ok && first.reason === "unusable" ? labeller.label(inputs) : first;
}

/**
 * `videos` with the result applied to those still waiting whose id is in `batchIds`: a video with labels is "done"
 * with them, any other "failed" with none. Videos not in the batch, or no longer waiting, are the same objects.
 */
function applyResult(videos: readonly Video[], batchIds: ReadonlySet<string>, labels: ReadonlyMap<string, VideoLabels>): Video[] {
  return videos.map((video) => {
    if (!batchIds.has(video.id) || !isAwaitingClassification(video)) return video;
    const given = labels.get(video.id);
    if (given !== undefined) return { ...video, ...given, classification: "done", labelsVersion: LABELS_VERSION };
    const failed: Video = { ...video, classification: "failed", labelsVersion: LABELS_VERSION };
    for (const field of LABEL_FIELDS) delete failed[field];
    return failed;
  });
}
