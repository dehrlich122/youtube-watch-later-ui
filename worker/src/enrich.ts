// `POST /enrich`, one enrichment pass (M3-3 builds the body).
import type { AccountContext } from "./deps";
import { notBuilt } from "./errors";

/**
 * `POST /enrich`: load the list; take the first `ENRICH_PASS_SIZE` videos without `enrichment`, in list order
 * (`youtube.ts`); none, answer `handled` 0 and `remaining` 0 without calling YouTube or writing anything. Else
 * `ctx.deps.youtube.fetchDetails`: a failure answers `youtube-unavailable` with its message and changes nothing.
 * Else `saveDetails` for what was found; set "found" with `VIDEO_DETAIL_FIELDS` (and `lengthSeconds` where the video
 * has none) or "not-found" with `unavailable`; `saveList`; answer `EnrichResponse`.
 */
export async function handleEnrich(ctx: AccountContext): Promise<Response> {
  void ctx;
  return notBuilt("M3-3");
}
