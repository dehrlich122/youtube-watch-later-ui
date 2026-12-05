// The list's routes: `GET /library`, `POST /import`, `PATCH /video/:id` (M3-2 builds the bodies). The shapes are in
// shared/src/api.ts; the storage calls each one makes, in order, are in `store.ts`.
import type { AccountContext } from "./deps";
import { notBuilt } from "./errors";

/** `GET /library`: the store's `libraryResponseText()`, sent as it is (`Content-Type: application/json`). */
export async function handleLibrary(ctx: AccountContext): Promise<Response> {
  void ctx;
  return notBuilt("M3-2");
}

/**
 * `POST /import`: `validateImportRequest(ctx.body)` (`invalid-request` with its reasons); load list and archive;
 * `mergeImport` with `ctx.deps.now()` as `importedAt`; put back YouTube's length where the import's row had none
 * (`loadDetails`, M3-3's rule in shared/src/youtube.ts); save archive, log (`appendImportLogEntry`) and list; answer
 * `ImportResponse`.
 */
export async function handleImport(ctx: AccountContext): Promise<Response> {
  void ctx;
  return notBuilt("M3-2");
}

/**
 * `PATCH /video/:id`: `validateVideoPatch(ctx.body)`; load the list; `not-found` when `ctx.params.id` is not on it;
 * `saveMark` with the video's new watched and hidden, then `saveList`; answer the video as now stored.
 */
export async function handleVideoPatch(ctx: AccountContext): Promise<Response> {
  void ctx;
  return notBuilt("M3-2");
}
