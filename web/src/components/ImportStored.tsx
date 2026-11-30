import { useState } from "react";
import type { Library } from "shared";
import { downloadText } from "../lib/downloadText";
import type { ImportLog } from "../lib/importLog";
import { serialiseImportLog } from "../lib/importLog";
import { videoCount } from "../lib/receiveImport";

interface ImportStoredProps {
  library: Library | null;
  log: ImportLog;
  /** Removes the stored list; gives a message when the browser would not. */
  onForget: () => string | null;
}

/** What is kept in this browser: the list (when it was imported, how many, forget it) and the import log (download it). */
export function ImportStored({ library, log, onForget }: ImportStoredProps) {
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const forget = () => {
    setConfirming(false);
    const failed = onForget();
    setMessage(failed ?? "Your list was forgotten. The import log was kept, and the app shows the sample list again.");
  };

  return (
    <section className="import__section" aria-labelledby="import-stored">
      <h2 id="import-stored">Kept in this browser</h2>
      {library ? (
        <>
          <p>
            Your list was last imported {library.lastImportedAt ? formatWhen(library.lastImportedAt) : "at an unknown time"}. It holds{" "}
            {videoCount(library.videos.filter((video) => !video.unavailable).length)}.
          </p>
          {confirming ? (
            <fieldset className="import__confirm">
              <legend>Forget this list?</legend>
              <p>The app goes back to the sample list. Your import log is kept.</p>
              <button type="button" className="button button--primary" onClick={forget}>
                Yes, forget it
              </button>{" "}
              <button type="button" className="button" onClick={() => setConfirming(false)}>
                Keep it
              </button>
            </fieldset>
          ) : (
            <button type="button" className="button" onClick={() => setConfirming(true)}>
              Forget this list
            </button>
          )}
        </>
      ) : (
        <p>No list has been imported in this browser yet.</p>
      )}
      {message ? <p role="status">{message}</p> : null}
      {log.entries.length > 0 ? (
        <p>
          <button
            type="button"
            className="button"
            onClick={() => {
              const file = serialiseImportLog(log, new Date().toISOString());
              downloadText(file.fileName, file.text, "application/json");
            }}
          >
            Download import log
          </button>{" "}
          <span className="import__note">
            {log.entries.length === 1 ? "1 import" : `${log.entries.length} imports`} so far. The file is saved to your computer and sent nowhere.
          </span>
        </p>
      ) : null}
    </section>
  );
}

function formatWhen(iso: string): string {
  const time = new Date(iso);
  return Number.isNaN(time.getTime()) ? iso : time.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}
