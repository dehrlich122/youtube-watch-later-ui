// The bookmarklet's half of the tab hand-off in shared/src/export.ts: open the app's import page, hear `ready` and
// `received` from that tab only, and post to that tab only, always with the app's origin as the target.
import { type AppMessage, type BookmarkletMessage, HANDOFF_MESSAGES } from "shared";
import type { Clock } from "./timing";

const POLL_MS = 100;

export interface AppTab {
  /** True once the app tab has said `ready` (it may say it again: a reload, or coming back to the page). */
  readonly ready: boolean;
  /** True once the app tab has answered a list with `received`, accepted or not. */
  readonly received: boolean;
  post(message: BookmarkletMessage): void;
  /** Resolves true as soon as the tab is ready; false after `timeoutMs`, when the tab is closed, or on abort. */
  waitForReady(timeoutMs: number, clock: Clock, signal?: AbortSignal): Promise<boolean>;
  /** Resolves true as soon as the tab has answered with `received`; false after `timeoutMs`, when it is closed, or on abort. */
  waitForReceived(timeoutMs: number, clock: Clock, signal?: AbortSignal): Promise<boolean>;
  /** Stops listening. */
  dispose(): void;
}

export interface AppTabOptions {
  window: Window;
  /** The import page's full address (the app's address plus `#import`). */
  importUrl: string;
  /** The app tab said `ready`, each time it does, until it has answered a list (after that it is not called). */
  onReady(): void;
  /** The app tab answered the list with `received`. */
  onReceived(accepted: boolean, reasons: string[]): void;
}

/**
 * Opens the import page in a new tab. Call it in the same tick as the click, before anything is awaited, or the
 * browser's pop-up blocker refuses. Returns null when no tab could be opened (nothing is listened to then).
 */
export function openAppTab(options: AppTabOptions): AppTab | null {
  const { window: host, importUrl } = options;
  const appOrigin = new URL(importUrl).origin;
  const tab = host.open(importUrl, "_blank");
  if (!tab) return null;

  let ready = false;
  let received = false;
  const listener = (event: Event) => {
    const { origin, source, data } = event as MessageEvent;
    if (origin !== appOrigin || source !== tab) return;
    const message = parseAppMessage(data);
    if (!message) return;
    if (message.type === HANDOFF_MESSAGES.ready) {
      ready = true;
      if (!received) options.onReady();
    } else {
      received = true;
      options.onReceived(message.accepted, message.reasons);
    }
  };
  host.addEventListener("message", listener);

  // Looks again every `POLL_MS` until the thing happens, the time is up, the tab is closed or the run aborted.
  const waitFor = async (happened: () => boolean, timeoutMs: number, clock: Clock, signal?: AbortSignal) => {
    const deadline = clock.now() + timeoutMs;
    while (!happened() && !tab.closed && !signal?.aborted && clock.now() < deadline) await clock.sleep(POLL_MS);
    return happened();
  };

  return {
    get ready() {
      return ready;
    },
    get received() {
      return received;
    },
    post(message) {
      try {
        tab.postMessage(message, appOrigin);
      } catch {
        // A tab that has gone away cannot be told anything; the status box carries on without it.
      }
    },
    waitForReady: (timeoutMs, clock, signal) => waitFor(() => ready, timeoutMs, clock, signal),
    waitForReceived: (timeoutMs, clock, signal) => waitFor(() => received, timeoutMs, clock, signal),
    dispose() {
      host.removeEventListener("message", listener);
    },
  };
}

function parseAppMessage(data: unknown): AppMessage | null {
  if (typeof data !== "object" || data === null) return null;
  const message = data as Record<string, unknown>;
  if (message.type === HANDOFF_MESSAGES.ready) return { type: HANDOFF_MESSAGES.ready };
  if (message.type === HANDOFF_MESSAGES.received && typeof message.accepted === "boolean") {
    const reasons = Array.isArray(message.reasons) ? message.reasons.filter((r) => typeof r === "string") : [];
    return { type: HANDOFF_MESSAGES.received, accepted: message.accepted, reasons };
  }
  return null;
}
