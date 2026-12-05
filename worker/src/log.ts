// `GET /log`: the account's import log, with what YouTube knows filled in when it is read.
import { LOGGED_DETAIL_FIELDS, type LoggedVideo, type LogResponse } from "shared";
import type { AccountContext } from "./deps";
import { jsonResponse } from "./errors";
import type { StoredDetails } from "./store";

/**
 * `GET /log`: the store's `loadLog()`, each logged video given the `LOGGED_DETAIL_FIELDS` that `loadDetails` knows for
 * it (shared/src/youtube.ts); the stored log is never rewritten. Answers `LogResponse`.
 */
export async function handleLog(ctx: AccountContext): Promise<Response> {
  const store = await ctx.deps.openStore(ctx.email);
  const log = await store.loadLog();
  // The details are read for every account, as store.ts counts (2 reads); the log and the details are separate values.
  const ids = log.entries.flatMap((entry) => loggedVideos(entry).map((video) => video.id));
  const details = await store.loadDetails(ids);
  for (const entry of log.entries) {
    for (const video of loggedVideos(entry)) {
      const known = details.get(video.id);
      if (known !== undefined) fillDetails(video, known);
    }
  }
  const body: LogResponse = log;
  return jsonResponse(body);
}

/** The videos an entry holds in full: a "full" entry's list, a "changes" entry's added videos. */
function loggedVideos(entry: LogResponse["entries"][number]): LoggedVideo[] {
  return entry.kind === "full" ? entry.videos : entry.added;
}

/** Sets each `LOGGED_DETAIL_FIELDS` field `details` has on `video` (a copy loaded for this request). */
function fillDetails(video: LoggedVideo, details: StoredDetails): void {
  for (const field of LOGGED_DETAIL_FIELDS) {
    const value = details[field];
    if (value !== undefined) Object.assign(video, { [field]: value });
  }
}
