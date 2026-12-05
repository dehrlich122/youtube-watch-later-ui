// Scrolls Watch Later to the end so every row is loaded. The end is the continuation element leaving the list; if
// rows stop arriving while it is still there, the run fails rather than hand over a partial list (the app would
// archive videos that are still on Watch Later).
import { countRows, hasMoreToLoad, LIST_SELECTOR, readHeaderCount } from "./readPage";
import type { Clock } from "./timing";

const DEFAULT_STALL_MS = 20_000;
const DEFAULT_POLL_MS = 300;

export interface ScrollProgress {
  /** Rows on the page so far. */
  loaded: number;
  /** The header's count, when it can be read. */
  total?: number;
}

/**
 * The header's count when it can be shown beside the rows, otherwise undefined. The header counts unavailable videos
 * that have no row, so the rows can never pass it; if they do, the count is not trusted and left out everywhere.
 */
export function knownTotal({ loaded, total }: ScrollProgress): number | undefined {
  return total === undefined || loaded > total ? undefined : total;
}

export interface ScrollEnv extends Clock {
  document: Document;
  /** Moves the window to the bottom of the page. */
  scrollToBottom(): void;
  /** Called at the start and each time the row count changes. */
  onProgress(progress: ScrollProgress): void;
  /** Stops the loop at its next turn. */
  signal?: AbortSignal;
  /** How long with no new row, while more is still to load, before giving up. Default 20 seconds. */
  stallMs?: number;
  /** How long between looks at the page. Default 300 ms. */
  pollMs?: number;
}

export type ScrollResult = { ok: true } | { ok: false; message: string };

export async function scrollToEnd(env: ScrollEnv): Promise<ScrollResult> {
  const stallMs = env.stallMs ?? DEFAULT_STALL_MS;
  const pollMs = env.pollMs ?? DEFAULT_POLL_MS;
  const { document } = env;

  let rows = countRows(document);
  let lastGrowth = env.now();
  report(env, rows);

  for (;;) {
    if (env.signal?.aborted) return { ok: false, message: "Stopped." };
    const current = countRows(document);
    if (current !== rows) {
      rows = current;
      lastGrowth = env.now();
      report(env, rows);
    }
    // No list on the page yet is not "the end": it may still be drawing, and an empty list sent now would look like
    // a Watch Later with nothing in it.
    if (document.querySelector(LIST_SELECTOR) !== null && !hasMoreToLoad(document)) {
      await env.sleep(pollMs);
      if (countRows(document) === rows && !hasMoreToLoad(document)) return { ok: true };
      continue;
    }
    if (env.now() - lastGrowth >= stallMs) return { ok: false, message: stallMessage(document, rows) };
    env.scrollToBottom();
    await env.sleep(pollMs);
  }
}

function report(env: ScrollEnv, loaded: number): void {
  const total = readHeaderCount(env.document);
  env.onProgress(total === undefined ? { loaded } : { loaded, total });
}

function stallMessage(document: Document, rows: number): string {
  if (document.querySelector(LIST_SELECTOR) === null) {
    return "Could not find the Watch Later list on this page. Nothing was sent. Reload the page and try again.";
  }
  return `Watch Later stopped loading after ${rows.toLocaleString("en-US")} videos. Nothing was sent. Try again.`;
}
