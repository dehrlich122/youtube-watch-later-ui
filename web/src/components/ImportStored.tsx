import { useEffect, useRef, useState } from "react";
import { type ImportLog, type Library, serialiseImportLog } from "shared";
import type { ApiResult } from "../lib/apiClient";
import { downloadText } from "../lib/downloadText";
import { shownVideoCount } from "../lib/receiveImport";

interface ImportStoredProps {
  library: Library | null;
  /** False when signed out: the list is not shown and the log cannot be fetched. */
  signedIn: boolean;
  /** True while signed in and the Worker has not yet said what the account holds. */
  loading: boolean;
  /** Asks the Worker for the account's import log. */
  onFetchLog: () => Promise<ApiResult<ImportLog>>;
}

/** What is kept with the account: the list (when it was imported, how many) and the import log (download it). */
export function ImportStored({ library, signedIn, loading, onFetchLog }: ImportStoredProps) {
  // A new object each time, so the same words said twice are still announced and still take focus.
  const [message, setMessage] = useState<{ text: string } | null>(null);
  // Not state and not `disabled`: a button that disables itself under a click drops the person's place on the page.
  const fetching = useRef(false);
  const messageRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (message) messageRef.current?.focus();
  }, [message]);
  // Signing out leaves nothing to say about the log.
  useEffect(() => {
    if (!signedIn) setMessage(null);
  }, [signedIn]);

  const download = async () => {
    if (fetching.current) return;
    fetching.current = true;
    setMessage(null);
    const result = await onFetchLog();
    fetching.current = false;
    if (!result.ok) return setMessage({ text: result.error.message });
    const file = serialiseImportLog(result.value, new Date().toISOString());
    downloadText(file.fileName, file.text, "application/json");
  };

  return (
    <section className="import__section" aria-labelledby="import-stored">
      <h2 id="import-stored">Your list</h2>
      {library ? (
        <p>
          Your list was last imported {library.lastImportedAt ? formatWhen(library.lastImportedAt) : "at an unknown time"}. It holds{" "}
          {shownVideoCount(library)}.
        </p>
      ) : (
        <p>{!signedIn ? "Sign in to see your list." : loading ? "Loading your list…" : "No list has been imported yet."}</p>
      )}
      <p role="status" className="import__status" ref={messageRef} tabIndex={-1}>
        {message?.text}
      </p>
      {signedIn ? (
        <p>
          <button type="button" className="button" onClick={() => void download()}>
            Download import log
          </button>{" "}
          <span className="import__note">The file is saved to your computer.</span>
        </p>
      ) : null}
    </section>
  );
}

function formatWhen(iso: string): string {
  const time = new Date(iso);
  return Number.isNaN(time.getTime()) ? iso : time.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}
