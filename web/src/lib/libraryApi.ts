// The app's four calls to the Worker that carry the list (M3), and the enrichment loop that runs `POST /enrich` until
// nothing waits. Typed and thin: every request goes through `callApi`, which never throws, and the session token goes
// only into its header. No React here; `useSyncedLibrary` keeps what these say in state.
import type { ApiError, ClassifyResponse, EnrichResponse, ExportPayload, ImportLog, ImportRequest, ImportResponse, ImportVia, Library, LibraryResponse, Video, VideoPatch, VideoPatchResponse } from "shared";
import { type ApiResult, callApi } from "./apiClient";

/** What every call needs: the Worker's address, the session token and the `fetch` to use (a fake in tests). */
export interface ApiContext {
  baseUrl: string;
  token: string;
  fetch: typeof fetch;
}

/** `GET /library`. */
export function fetchLibrary(ctx: ApiContext): Promise<ApiResult<LibraryResponse>> {
  return callApi<LibraryResponse>({ ...ctx, route: "library" });
}

/** `POST /import` with a payload the caller has already checked, and how it arrived. */
export function sendImport(ctx: ApiContext, payload: ExportPayload, via: ImportVia): Promise<ApiResult<ImportResponse>> {
  const body: ImportRequest = { payload, via };
  return callApi<ImportResponse>({ ...ctx, route: "import", body });
}

/** `POST /enrich`: one pass. */
export function runEnrichPass(ctx: ApiContext): Promise<ApiResult<EnrichResponse>> {
  return callApi<EnrichResponse>({ ...ctx, route: "enrich" });
}

/** `POST /classify`: one labelling pass (M4). */
export function runClassifyPass(ctx: ApiContext): Promise<ApiResult<ClassifyResponse>> {
  return callApi<ClassifyResponse>({ ...ctx, route: "classify" });
}

/** `GET /log`: the account's import log. */
export function fetchLog(ctx: ApiContext): Promise<ApiResult<ImportLog>> {
  return callApi<ImportLog>({ ...ctx, route: "log" });
}

/** `PATCH /video/:id`: set watched and/or hidden on one video. Answers the video as now stored. */
export function sendMark(ctx: ApiContext, id: string, patch: VideoPatch): Promise<ApiResult<Video>> {
  return callApi<VideoPatchResponse>({ ...ctx, route: "video", videoId: id, body: patch });
}

/** A mark the person made that the Worker has not yet answered. */
export interface PendingMark {
  id: string;
  patch: VideoPatch;
}

/** The list with each pending mark applied in order (a later one wins on a field both set). A mark for an id not on the list is ignored. Does not change its input; with no marks, returns the list itself. */
export function applyMarks(library: Library, marks: PendingMark[]): Library {
  if (marks.length === 0) return library;
  const byId = new Map<string, VideoPatch>();
  for (const { id, patch } of marks) byId.set(id, { ...byId.get(id), ...patch });
  let changed = false;
  const videos = library.videos.map((video) => {
    const patch = byId.get(video.id);
    if (!patch) return video;
    changed = true;
    return { ...video, ...patch };
  });
  return changed ? { ...library, videos } : library;
}

/** The list with each of `videos` swapped in by id, order kept. An id that is not on the list is ignored. Does not change its input. */
export function applyEnriched(library: Library, videos: Video[]): Library {
  if (videos.length === 0) return library;
  const changed = new Map(videos.map((video) => [video.id, video]));
  return { ...library, videos: library.videos.map((video) => changed.get(video.id) ?? video) };
}

/** Most passes one run makes, however the Worker answers. A few thousand videos go in a pass, so this is far more than a list needs. */
export const MAX_ENRICH_PASSES = 1000;

/** What one finished pass tells `onPass`. */
interface EnrichPass {
  /** The videos the pass changed, as now stored. */
  videos: Video[];
  /** Videos no longer waiting, of `total`. */
  done: number;
  total: number;
  /** Videos still waiting, as the Worker counted them. */
  remaining: number;
}

export interface EnrichmentOptions {
  /** How many videos wait as the run starts; 0 means there is nothing to do and no request is made. */
  total: number;
  /** Called after each pass that succeeded, in order. */
  onPass: (pass: EnrichPass) => void;
  /** Asked before each request, and again when its answer arrives: true ends the run quietly (the answer is then dropped). */
  shouldStop: () => boolean;
}

/** How a run ended: all done, or stopped quietly by `shouldStop` (`stopped`), or at the first error, with `done` as it stood. */
export type EnrichmentEnd = { ok: true; done: number; stopped: boolean } | { ok: false; status: number; error: ApiError; done: number };

function stuck(remaining: number, done: number): EnrichmentEnd {
  const message = `The server is making no progress getting video details (${remaining} still waiting). Try again later.`;
  return { ok: false, status: 200, error: { code: "internal", message }, done };
}

/**
 * Calls `POST /enrich` until the Worker says nothing remains. Stops at the first error and returns it. A pass that
 * handled nothing while videos remain, or that left no fewer waiting than the pass before it, is such an error (the
 * Worker is stuck), and `MAX_ENRICH_PASSES` bounds the run whatever else happens. Never throws.
 */
export async function runEnrichment(ctx: ApiContext, options: EnrichmentOptions): Promise<EnrichmentEnd> {
  const { total, onPass, shouldStop } = options;
  let done = 0;
  let previousRemaining = Number.POSITIVE_INFINITY;
  if (total <= 0) return { ok: true, done, stopped: false };
  let remaining = total;
  for (let pass = 0; pass < MAX_ENRICH_PASSES; pass++) {
    if (shouldStop()) return { ok: true, done, stopped: true };
    const result = await runEnrichPass(ctx);
    if (shouldStop()) return { ok: true, done, stopped: true };
    if (!result.ok) return { ...result, done };
    const { handled, videos } = result.value;
    remaining = result.value.remaining;
    done = Math.max(0, Math.min(total, total - remaining));
    onPass({ videos, done, total, remaining });
    if (remaining <= 0) return { ok: true, done, stopped: false };
    if (handled <= 0 || remaining >= previousRemaining) return stuck(remaining, done);
    previousRemaining = remaining;
  }
  return stuck(remaining, done);
}
