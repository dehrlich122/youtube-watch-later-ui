// The list's routes: `GET /library`, `POST /import`, `PATCH /video/:id`. The shapes are in shared/src/api.ts; the
// storage calls each one makes, in order, are in `store.ts`.
import {
  appendImportLogEntry,
  type ImportResponse,
  type ImportResult,
  mergeImport,
  type Video,
  type VideoPatchResponse,
  validateImportRequest,
  validateVideoPatch,
} from "shared";
import type { AccountContext } from "./deps";
import { errorResponse, jsonResponse } from "./errors";
import { type AccountStore, libraryResponseOf, type StoredList } from "./store";

/** `GET /library`: the store's `libraryResponseText()`, sent as it is (`Content-Type: application/json`). */
export async function handleLibrary(ctx: AccountContext): Promise<Response> {
  const store = await ctx.deps.openStore(ctx.email);
  return new Response(await store.libraryResponseText(), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

/**
 * `POST /import`: `validateImportRequest(ctx.body)` (`invalid-request` with its reasons); load list and archive;
 * `mergeImport` with `ctx.deps.now()` as `importedAt`; put back YouTube's length where the import's row had none
 * (`loadDetails`, M3-3's rule in shared/src/youtube.ts); save archive, log (`appendImportLogEntry`) and list; answer
 * `ImportResponse`.
 */
export async function handleImport(ctx: AccountContext): Promise<Response> {
  const check = validateImportRequest(ctx.body);
  if (!check.ok) return errorResponse("invalid-request", undefined, check.reasons);
  const { payload, via } = check.request;

  const store = await ctx.deps.openStore(ctx.email);
  // `loadList` reads the list and the marks, so the one call gives the videos with their marks applied.
  const [list, archive, log] = await Promise.all([store.loadList(), store.loadArchive(), store.loadLog()]);
  const stored = list === null ? null : { ...list, archive };
  const merged = mergeImport(stored, payload, ctx.deps.now().toISOString());
  const result = await restoreLengths(store, merged, list);

  const saved: StoredList = {
    videos: result.library.videos,
    updatedAt: result.library.updatedAt,
    lastImportedAt: result.importedAt,
  };
  await store.saveArchive(result.library.archive ?? []);
  await store.saveLog(appendImportLogEntry(log, payload, result, via));
  await store.saveList(saved);

  const { library, awaitingEnrichment, awaitingClassification } = libraryResponseOf(saved);
  const body: ImportResponse = {
    library: library as NonNullable<typeof library>,
    summary: result.summary,
    first: result.first,
    awaitingEnrichment,
    awaitingClassification,
  };
  return jsonResponse(body);
}

/**
 * `PATCH /video/:id`: `validateVideoPatch(ctx.body)`; load the list; `not-found` when `ctx.params.id` is not on it;
 * `saveMark` with the video's new watched and hidden, then `saveList`; answer the video as now stored.
 */
export async function handleVideoPatch(ctx: AccountContext): Promise<Response> {
  const check = validateVideoPatch(ctx.body);
  if (!check.ok) return errorResponse("invalid-request", undefined, check.reasons);

  const store = await ctx.deps.openStore(ctx.email);
  const list = await store.loadList();
  const id = ctx.params.id;
  const video = list?.videos.find((candidate) => candidate.id === id);
  if (list === null || video === undefined) return errorResponse("not-found", "That video is not on your list.");

  const changed: Video = {
    ...video,
    watched: check.patch.watched ?? video.watched,
    hidden: check.patch.hidden ?? video.hidden,
  };
  // The marks first, then the list: a list saved first would carry the older marks' stamp with the newer marks in it
  // (store.ts, "Two devices at once"). `updatedAt` stays as the last import left it: a mark is not a list change.
  await store.saveMark(id, { watched: changed.watched, hidden: changed.hidden });
  await store.saveList({ ...list, videos: list.videos.map((candidate) => (candidate.id === id ? changed : candidate)) });
  const body: VideoPatchResponse = changed;
  return jsonResponse(body);
}

/**
 * An import takes each video's length from the page, so a video whose row has none loses a length that came from
 * YouTube (shared/src/youtube.ts). Puts YouTube's stored length back on every video of the merged list that has none
 * but was found by YouTube, and takes that out of what the import is said to have changed: a restored length equal
 * to the one the video had before is neither in `changed` (so not in the log) nor in `summary.updated`. Reads the
 * details (one KV read) only when some video needs it.
 */
async function restoreLengths(store: AccountStore, merged: ImportResult, before: StoredList | null): Promise<ImportResult> {
  const lacking = merged.library.videos.filter((video) => video.lengthSeconds === undefined && video.enrichment === "found");
  if (lacking.length === 0) return merged;
  const details = await store.loadDetails(lacking.map((video) => video.id));
  const restored = new Map<string, number>();
  for (const video of lacking) {
    const length = details.get(video.id)?.lengthSeconds;
    if (length !== undefined) restored.set(video.id, length);
  }
  if (restored.size === 0) return merged;

  const lengthBefore = new Map((before?.videos ?? []).map((video) => [video.id, video.lengthSeconds] as const));
  const videos = merged.library.videos.map((video) => {
    const length = restored.get(video.id);
    return length === undefined ? video : { ...video, lengthSeconds: length };
  });
  const changed = merged.changed.flatMap((change) => {
    // Only a length equal to the one the video had is no change; another value was still cleared from the page's row.
    const unchanged = change.cleared.includes("lengthSeconds") && restored.get(change.id) === lengthBefore.get(change.id);
    if (!unchanged) return [change];
    const cleared = change.cleared.filter((field) => field !== "lengthSeconds");
    return cleared.length === 0 && Object.keys(change.set).length === 0 ? [] : [{ ...change, cleared }];
  });
  // Position alone is not an update (shared/src/import.ts), as in `mergeImport`.
  const updated = changed.filter(
    (change) =>
      Object.keys(change.set).some((field) => field !== "position") || change.cleared.some((field) => field !== "position"),
  ).length;
  return { ...merged, library: { ...merged.library, videos }, changed, summary: { ...merged.summary, updated } };
}
