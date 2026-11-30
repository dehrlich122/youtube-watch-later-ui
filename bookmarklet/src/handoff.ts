// The bookmarklet's half of the tab hand-off in shared/src/export.ts: open the app's import page, hear `ready` and
// `received` from that tab only, and post to that tab only, always with the app's origin as the target.
import { type AppMessage, type BookmarkletMessage, HANDOFF_MESSAGES } from "shared";
import type { Clock } from "./timing";

const READY_POLL_MS = 100;

export interface AppTab {
  /** True once the app tab has said `ready`. */
  readonly ready: boolean;
  post(message: BookmarkletMessage): void;
  /** Resolves true as soon as the tab is ready; false after `timeoutMs`, when the tab is closed, or on abort. */
  waitForReady(timeoutMs: number, clock: Clock, signal?: AbortSignal): Promise<boolean>;
  /** Stops listening. */
  dispose(): void;
}

export interface AppTabOptions {
  window: Window;
  /** The import page's full address (the app's address plus `#import`). */
  importUrl: string;
  /** The app tab said `ready`. */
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
  const listener = (event: Event) => {
    const { origin, source, data } = event as MessageEvent;
    if (origin !== appOrigin || source !== tab) return;
    const message = parseAppMessage(data);
    if (!message) return;
    if (message.type === HANDOFF_MESSAGES.ready) {
      if (ready) return;
      ready = true;
      options.onReady();
    } else {
      options.onReceived(message.accepted, message.reasons);
    }
  };
  host.addEventListener("message", listener);

  return {
    get ready() {
      return ready;
    },
    post(message) {
      try {
        tab.postMessage(message, appOrigin);
      } catch {
        // A tab that has gone away cannot be told anything; the status box carries on without it.
      }
    },
    async waitForReady(timeoutMs, clock, signal) {
      const deadline = clock.now() + timeoutMs;
      while (!ready && !tab.closed && !signal?.aborted && clock.now() < deadline) await clock.sleep(READY_POLL_MS);
      return ready;
    },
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
