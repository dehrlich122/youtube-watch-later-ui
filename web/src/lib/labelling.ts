// The labelling loop (M4): `POST /classify` passes, one at a time, until nothing waits, and how far along the list is.
// The rules are those on `ClassifyResponse` and `ClassifyNext` in shared/src/api.ts, except that a `more` that handled
// nothing but brought videos back is normal (another device labelled that batch during the call). No React here:
// `useSyncedLibrary` keeps what these say in state. Every wait goes through an injectable `sleep`, so tests never wait.
import { type ApiError, CLASSIFY_PASS_GAP_SECONDS, CLASSIFY_RETRIES, isAwaitingClassification, isClassifiedUnderCurrentList, type Video } from "shared";
import { type ApiContext, runClassifyPass } from "./libraryApi";

/** How far labelling has got, worked out from the list itself so a run picked up on another day reads right. */
export interface LabellingProgress {
  /** Videos with a `classification` from the current label list, of those that are found and available. */
  done: number;
  /** Videos found and available: `done` plus the ones still waiting. */
  total: number;
}

/** Videos YouTube found and that are not `unavailable`: done are those classified under the current list ("failed" counts; one labelled under an older list waits again), the rest wait. */
export function labellingProgress(videos: Video[]): LabellingProgress {
  let done = 0;
  let total = 0;
  for (const video of videos) {
    if (isClassifiedUnderCurrentList(video) && video.enrichment === "found" && video.unavailable !== true) {
      done++;
      total++;
    } else if (isAwaitingClassification(video)) total++;
  }
  return { done, total };
}

/** Whether any video on the list waits for labels. */
export function hasVideosToLabel(videos: Video[]): boolean {
  return videos.some(isAwaitingClassification);
}

/** Most passes one run makes, however the Worker answers: a hundred videos go in a pass, so this is far more than a list needs. */
export const MAX_LABELLING_PASSES = 2000;

export interface LabellingOptions {
  /** Called with the videos each answered pass changed (as now stored), in order, before the loop goes on. */
  onPass: (videos: Video[]) => void;
  /** Asked before each wait and request, and again when an answer arrives: true ends the run quietly (the answer is then dropped). */
  shouldStop: () => boolean;
  /** Asked before each request: true ends the run quietly after the pass in flight (its answer is still applied), so something else can have the floor. */
  shouldYield?: () => boolean;
  /** Waits that many milliseconds. Defaults to a real timer. */
  sleep?: (ms: number) => Promise<void>;
  /** The time in milliseconds. Defaults to `Date.now`. */
  now?: () => number;
}

/**
 * How a run ended: `finished` (nothing waits, or the Worker said so), `stopped` (by `shouldStop` or `shouldYield`),
 * `paused` (`CLASSIFY_RETRIES` `retry` answers in a row), `daily-limit` (not an error), or `failed` at the first error.
 */
export type LabellingEnd =
  | { kind: "finished" }
  | { kind: "stopped" }
  | { kind: "paused" }
  | { kind: "daily-limit" }
  | { kind: "failed"; error: ApiError };

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function failed(message: string): LabellingEnd {
  return { kind: "failed", error: { code: "internal", message } };
}

/**
 * Calls `POST /classify` one pass at a time: the next only after the last answered, and never sooner than
 * `CLASSIFY_PASS_GAP_SECONDS` after the last was started (and, after a `retry`, `afterSeconds` after it answered).
 * Stops at the first error. A `more` that handled nothing and changed nothing is an error (the Worker is making no
 * progress), and `MAX_LABELLING_PASSES` bounds the run whatever else happens. Never throws.
 */
export async function runLabelling(ctx: ApiContext, options: LabellingOptions): Promise<LabellingEnd> {
  const { onPass, shouldStop, shouldYield = () => false, sleep = realSleep, now = Date.now } = options;
  let lastStart = Number.NEGATIVE_INFINITY;
  let notBefore = Number.NEGATIVE_INFINITY;
  let retries = 0;
  for (let pass = 0; pass < MAX_LABELLING_PASSES; pass++) {
    if (shouldStop() || shouldYield()) return { kind: "stopped" };
    const wait = Math.max(notBefore, lastStart + CLASSIFY_PASS_GAP_SECONDS * 1000) - now();
    if (wait > 0) {
      await sleep(wait);
      if (shouldStop() || shouldYield()) return { kind: "stopped" };
    }
    lastStart = now();
    const result = await runClassifyPass(ctx);
    if (shouldStop()) return { kind: "stopped" };
    if (!result.ok) return { kind: "failed", error: result.error };
    const { handled, remaining, videos, next } = result.value;
    if (videos.length > 0) onPass(videos);
    switch (next.action) {
      case "finished":
        return { kind: "finished" };
      case "daily-limit":
        return { kind: "daily-limit" };
      case "retry":
        if (++retries >= CLASSIFY_RETRIES) return { kind: "paused" };
        notBefore = now() + next.afterSeconds * 1000;
        break;
      case "more":
        // Only a pass that labelled something starts the count of retries again; one that only brought back what another device labelled does not.
        if (handled > 0) retries = 0;
        if (handled <= 0 && videos.length === 0) return failed(`The server is making no progress labelling videos (${remaining} still waiting). Try again later.`);
        break;
      default:
        return failed("The server answered in a way this app could not read. Try again in a moment.");
    }
  }
  return failed("Labelling stopped because it was taking far too many steps. Try again later.");
}
