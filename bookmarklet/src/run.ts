// One run of the bookmarklet, start to finish: check the page, open the app tab, scroll, read, hand over (or offer
// the copy), and keep the status box honest. It touches the page only through `env`, so tests give it a jsdom window.
import { type BookmarkletMessage, type ExportPayload, HANDOFF_MESSAGES } from "shared";
import { copyText } from "./clipboard";
import { type AppTab, openAppTab } from "./handoff";
import { isWatchLaterPage } from "./page";
import { buildPayload } from "./payload";
import { readList } from "./readPage";
import { type ScrollProgress, scrollToEnd } from "./scroll";
import { createStatusBox } from "./statusBox";
import { type Clock, systemClock } from "./timing";
import {
  COPY_LABEL,
  COPY_REFUSED,
  copiedText,
  copyOfferText,
  crashText,
  doneText,
  NO_TAB,
  progressText,
  refusedText,
  sentText,
  TAB_SILENT,
  WRONG_PAGE,
} from "./wording";

/** How long to wait for the app tab's `ready` once the list is complete. */
const READY_WAIT_MS = 30_000;
/** Where the previous run on this page left its way to clean itself up. */
const MARKER = "__wloBookmarklet";

export interface RunConfig {
  /** The app's address, built in at build time, e.g. "https://dehrlich122.github.io/youtube-watch-later-ui/". */
  appAddress: string;
  /** The bookmarklet's own version, e.g. "1" or "1-local". */
  version: string;
}

export interface RunEnv extends Clock {
  window: Window;
  scrollToBottom(): void;
}

function browserEnv(win: Window): RunEnv {
  return {
    ...systemClock,
    window: win,
    scrollToBottom: () => win.scrollTo(0, win.document.documentElement.scrollHeight),
  };
}

/** Resolves when this run has delivered the list, offered the copy, or failed; the app's answer can come after. */
export async function runBookmarklet(config: RunConfig, env: RunEnv = browserEnv(window)): Promise<void> {
  const win = env.window;
  const marked = win as unknown as Record<string, unknown>;

  // A second click on the same page replaces the first run: its box, listener and loop go away first.
  if (typeof marked[MARKER] === "function") (marked[MARKER] as () => void)();

  const abort = new AbortController();
  let tab: AppTab | null = null;
  const stop = () => {
    abort.abort();
    tab?.dispose();
    box.remove();
    if (marked[MARKER] === stop) delete marked[MARKER];
  };
  const box = createStatusBox(win.document, stop);
  marked[MARKER] = stop;

  if (!isWatchLaterPage(win.location.href)) {
    box.setText(WRONG_PAGE, "error");
    return;
  }

  const importUrl = new URL("#import", config.appAddress).href;
  let latest: ScrollProgress | undefined;
  let sent = { count: 0, skipped: 0 };
  const startedAt = env.now();

  // First, in the same tick as the click: the browser lets a user action open a tab, and the long scroll ends it.
  tab = openAppTab({
    window: win,
    importUrl,
    onReady: () => {
      if (latest) tab?.post(progressMessage(latest));
    },
    onReceived: (accepted, reasons) => {
      if (accepted) box.setText(doneText(sent.count, sent.skipped), "done");
      else box.setText(refusedText(reasons), "error");
    },
  });

  const fail = async (message: string) => {
    box.setText(message, "error");
    if (tab && (await tab.waitForReady(READY_WAIT_MS, env, abort.signal))) tab.post({ type: HANDOFF_MESSAGES.error, message });
  };

  const offerCopy = (payload: ExportPayload, why: string) => {
    const json = JSON.stringify(payload);
    box.setText(copyOfferText(why, payload.videos.length, importUrl));
    box.setAction(COPY_LABEL, async () => {
      if (await copyText(win, json)) {
        box.setText(copiedText(importUrl), "done");
        box.setAction(null);
      } else {
        box.setText(COPY_REFUSED, "error");
      }
    });
  };

  try {
    const progress = (p: ScrollProgress) => {
      latest = p;
      box.setText(progressText(p));
      if (tab?.ready) tab.post(progressMessage(p));
    };
    const scrolled = await scrollToEnd({ ...env, document: win.document, onProgress: progress, signal: abort.signal });
    if (abort.signal.aborted) return;
    if (!scrolled.ok) return await fail(scrolled.message);

    const reading = readList(win.document);
    const payload = buildPayload({ reading, version: config.version, startedAt, finishedAt: env.now() });
    sent = { count: payload.videos.length, skipped: reading.skipped };

    if (!tab) return offerCopy(payload, NO_TAB);
    if (!(await tab.waitForReady(READY_WAIT_MS, env, abort.signal))) {
      if (!abort.signal.aborted) offerCopy(payload, TAB_SILENT);
      return;
    }
    tab.post({ type: HANDOFF_MESSAGES.list, payload });
    box.setText(sentText(sent.count, sent.skipped));
  } catch (error) {
    if (!abort.signal.aborted) await fail(crashText(error));
  }
}

function progressMessage(p: ScrollProgress): BookmarkletMessage {
  return p.total === undefined ? { type: HANDOFF_MESSAGES.progress, loaded: p.loaded } : { type: HANDOFF_MESSAGES.progress, loaded: p.loaded, total: p.total };
}
