// The Import page's side of the tab hand-off (shared/src/export.ts): say "ready" to the tab that opened this one,
// then listen for the bookmarklet's messages and report what they say. The checking and keeping of a list is done
// by `receive`; this only moves messages.
import { useEffect, useRef } from "react";
import { HANDOFF_MESSAGES, YOUTUBE_ORIGIN } from "shared";
import { type ReceiveOutcome, readBookmarkletMessage, receivedMessage } from "./receiveImport";

/** What the page shows about the list on its way in. */
export type ImportStatus =
  | { kind: "idle" }
  | { kind: "progress"; loaded: number; total?: number }
  | { kind: "error"; message: string }
  | { kind: "done"; outcome: ReceiveOutcome };

export function useHandoff(receive: (value: unknown) => ReceiveOutcome, onStatus: (status: ImportStatus) => void): void {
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
        const outcome = take(message.payload);
        show({ kind: "done", outcome });
        (event.source as Window | null)?.postMessage(receivedMessage(outcome), YOUTUBE_ORIGIN);
      }
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, []);
}
