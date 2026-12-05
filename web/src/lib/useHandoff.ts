// The Import page's side of the tab hand-off (shared/src/export.ts): say "ready" to the tab that opened this one,
// then listen for the bookmarklet's messages and report what they say. The checking and keeping of a list is done
// by `receive` (the Worker's import, so it takes a while); this only moves messages, and replies to the bookmarklet
// once `receive` has answered.
import { useEffect, useRef } from "react";
import { HANDOFF_MESSAGES, YOUTUBE_ORIGIN } from "shared";
import { readBookmarkletMessage, receivedMessage } from "./receiveImport";
import type { SyncOutcome } from "./useSyncedLibrary";

/** What the page shows about the list on its way in. */
export type ImportStatus =
  | { kind: "idle" }
  | { kind: "progress"; loaded: number; total?: number }
  | { kind: "error"; message: string }
  /** The list has arrived and is on its way to the Worker. */
  | { kind: "saving" }
  | { kind: "done"; outcome: SyncOutcome };

const FAILED: SyncOutcome = { ok: false, kind: "not-sent", reasons: ["Something went wrong while saving your list. Try again."] };

export function useHandoff(receive: (value: unknown) => Promise<SyncOutcome>, onStatus: (status: ImportStatus) => void): void {
  // The latest callbacks, so the listener is added once and not each time the page redraws.
  const latest = useRef({ receive, onStatus });
  latest.current = { receive, onStatus };

  useEffect(() => {
    // Opened by hand, with no opener: nothing to say to anyone.
    window.opener?.postMessage({ type: HANDOFF_MESSAGES.ready }, YOUTUBE_ORIGIN);

    const listen = (event: MessageEvent) => {
      const message = readBookmarkletMessage(event.origin, event.data);
      if (!message) return;
      const { receive: take, onStatus: show } = latest.current;
      if (message.type === HANDOFF_MESSAGES.progress) {
        show(
          message.total === undefined
            ? { kind: "progress", loaded: message.loaded }
            : { kind: "progress", loaded: message.loaded, total: message.total },
        );
      } else if (message.type === HANDOFF_MESSAGES.error) {
        show({ kind: "error", message: message.message });
      } else {
        const source = event.source as Window | null;
        show({ kind: "saving" });
        // The bookmarklet is answered only after the Worker has answered.
        void take(message.payload)
          .catch((): SyncOutcome => FAILED)
          .then((outcome) => {
            latest.current.onStatus({ kind: "done", outcome });
            source?.postMessage(receivedMessage(outcome), YOUTUBE_ORIGIN);
          });
      }
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, []);
}
