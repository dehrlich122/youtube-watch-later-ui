// `GET /log` (M3-2 builds the body; M3-3 adds the YouTube fields).
import type { AccountContext } from "./deps";
import { notBuilt } from "./errors";

/**
 * `GET /log`: the store's `loadLog()`, each logged video given the `LOGGED_DETAIL_FIELDS` that `loadDetails` knows for
 * it (shared/src/youtube.ts); the stored log is never rewritten. Answers `LogResponse`.
 */
export async function handleLog(ctx: AccountContext): Promise<Response> {
  void ctx;
  return notBuilt("M3-2");
}
