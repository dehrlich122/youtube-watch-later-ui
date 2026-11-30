// One run of the bookmarklet, start to finish: check the page, open the app tab, scroll, read, hand over (or offer
// the copy), and keep the status box honest. It touches the page only through `env`, so tests give it a jsdom window.
import { type BookmarkletMessage, type ExportPayload, HANDOFF_MESSAGES } from "shared";
import { copyText } from "./clipboard";
import { type AppTab, openAppTab } from "./handoff";
import { isWatchLaterPage } from "./page";
import { buildPayload } from "./payload";
import { readList } from "./readPage";
import { knownTotal, type ScrollProgress, scrollToEnd } from "./scroll";
import { createStatusBox } from "./statusBox";
import { type Clock, RECEIVED_WAIT_MS, systemClock } from "./timing";
import {
  COPY_LABEL,
  COPY_REFUSED,
  copiedText,
  copyOfferText,
  crashText,
  doneText,
  NO_TAB,
  NOT_CONFIRMED,
  progressText,
  refusedText,
  sentText,
  STOPPED,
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

/**
 * Resolves when this run has delivered the list (and the app answered, or did not in time), offered the copy, or
 * failed; the app's answer, or a tab that only now says `ready`, can still come after.
 */
export async function runBookmarklet(config: RunConfig, env: RunEnv = browserEnv(window)): Promise<void> {
  const win = env.window;
  const marked = win as unknown as Record<string, unknown>;

  // A second click on the same page replaces the first run: its box, listener and loop go away first.
  if (typeof marked[MARKER] === "function") (marked[MARKER] as () => void)();

  const abort = new AbortController();
  let tab: AppTab | null = null;
  // What the app tab is told whenever it says `ready` (it says it again after a reload or a return to the page):
  // the failure, else the list, else the progress so far. Once it has answered a list it is told nothing.
  let failure: string | undefined;
  let list: ExportPayload | undefined;
  let latest: ScrollProgress | undefined;
  let copyOffered = false;
  let sent = { count: 0, skipped: 0 };

  const stop = () => {
    win.removeEventListener("pagehide", stop);
    abort.abort();
    // Closed, or replaced by a second click, before the app confirmed anything: a listening tab is told so.
    if (failure === undefined && tab?.ready && !tab.received) tab.post({ type: HANDOFF_MESSAGES.error, message: STOPPED });
    tab?.dispose();
    box.remove();
    if (marked[MARKER] === stop) delete marked[MARKER];
  };
  const box = createStatusBox(win.document, stop);
  marked[MARKER] = stop;
  // The YouTube tab closed or reloaded: the app tab is told, as for a close of the box.
  win.addEventListener("pagehide", stop);

  if (!isWatchLaterPage(win.location.href)) {
    box.setText(WRONG_PAGE, "error");
    return;
  }

  const importUrl = new URL("#import", config.appAddress).href;
  const startedAt = env.now();

  const newestMessage = (): BookmarkletMessage | undefined => {
    if (failure !== undefined) return { type: HANDOFF_MESSAGES.error, message: failure };
    if (list) return { type: HANDOFF_MESSAGES.list, payload: list };
    return latest && progressMessage(latest);
  };

  // Tells the app tab the newest thing, if it is listening and has not answered a list yet.
  const tell = () => {
    const message = newestMessage();
    if (!message || !tab?.ready || tab.received) return;
    tab.post(message);
    // After the copy was offered, the box keeps saying so: the app's answer, if it comes, ends it either way.
    if (message.type === HANDOFF_MESSAGES.list && !copyOffered) box.setText(sentText(sent.count, sent.skipped));
  };

  // First, in the same tick as the click: the browser lets a user action open a tab, and the long scroll ends it.
  tab = openAppTab({
    window: win,
    importUrl,
    onReady: tell,
    onReceived: (accepted, reasons) => {
      if (accepted) box.setText(doneText(sent.count, sent.skipped), "done");
      else box.setText(refusedText(reasons), "error");
      box.setAction(null);
    },
  });

  const fail = (message: string) => {
    failure = message;
    box.setText(message, "error");
    tell();
  };

  const offerCopy = (payload: ExportPayload, why: string) => {
    copyOffered = true;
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
      tell();
    };
    const scrolled = await scrollToEnd({ ...env, document: win.document, onProgress: progress, signal: abort.signal });
    if (abort.signal.aborted) return;
    if (!scrolled.ok) return fail(scrolled.message);
    // YouTube is a single-page app: another playlist opened during the scroll fills the same list.
    if (!isWatchLaterPage(win.location.href)) return fail(WRONG_PAGE);

    const reading = readList(win.document);
    const payload = buildPayload({ reading, version: config.version, startedAt, finishedAt: env.now() });
    sent = { count: payload.videos.length, skipped: reading.skipped };
    list = payload;

    if (!tab) return offerCopy(payload, NO_TAB);
    const wasReady = tab.ready;
    if (!wasReady && !(await tab.waitForReady(READY_WAIT_MS, env, abort.signal))) {
      if (!abort.signal.aborted) offerCopy(payload, TAB_SILENT);
      return;
    }
    // A tab that was ready before the list existed has not been sent it yet; one that said ready while we waited was.
    if (wasReady) tell();
    if (!(await tab.waitForReceived(RECEIVED_WAIT_MS, env, abort.signal)) && !abort.signal.aborted) {
      offerCopy(payload, NOT_CONFIRMED);
    }
  } catch (error) {
    if (!abort.signal.aborted) fail(crashText(error));
  }
}

function progressMessage(p: ScrollProgress): BookmarkletMessage {
  const total = knownTotal(p);
  return total === undefined ? { type: HANDOFF_MESSAGES.progress, loaded: p.loaded } : { type: HANDOFF_MESSAGES.progress, loaded: p.loaded, total };
}
