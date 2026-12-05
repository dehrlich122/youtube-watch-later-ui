import { useEffect, useRef, useState } from "react";
import type { Library } from "shared";
import { downloadText } from "../lib/downloadText";
import type { ImportLog } from "../lib/importLog";
import { serialiseImportLog } from "../lib/importLog";
import { shownVideoCount } from "../lib/receiveImport";
import type { LibraryState } from "../lib/useLibrary";

interface ImportStoredProps {
  library: Library | null;
  log: ImportLog;
  /** Why the stored log cannot be read, and its text as stored; null when it can be read (or is absent). */
  logProblem: LibraryState["logProblem"];
  /** Removes the stored list; gives a message when the browser would not. */
  onForget: () => string | null;
  /** Removes the stored log that cannot be read; gives a message when the browser would not. */
  onStartNewLog: () => string | null;
}

/** What is kept in this browser: the list (when it was imported, how many, forget it) and the import log (download it). */
export function ImportStored({ library, log, logProblem, onForget, onStartNewLog }: ImportStoredProps) {
  // A new object each time, so the same words said twice are still announced and still take focus.
  const [message, setMessage] = useState<{ text: string } | null>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (message) messageRef.current?.focus();
  }, [message]);
  // A list stored again (by an import, here or in another tab) makes the news about the old one stale.
  useEffect(() => {
    if (library) setMessage(null);
  }, [library]);

  const forget = () => {
    const failed = onForget();
    setMessage({ text: failed ?? "Your list was forgotten. The import log was kept, and the app shows the sample list again." });
  };
  const startNewLog = () => {
    const failed = onStartNewLog();
    setMessage({ text: failed ?? "The old log was removed. The next import starts a new one." });
  };

  return (
    <section className="import__section" aria-labelledby="import-stored">
      <h2 id="import-stored">Kept in this browser</h2>
      {library ? (
        <>
          <p>
            Your list was last imported {library.lastImportedAt ? formatWhen(library.lastImportedAt) : "at an unknown time"}. It holds{" "}
            {shownVideoCount(library)}.
          </p>
          <TwoStepButton
            label="Forget this list"
            question="Forget this list?"
            explanation="The app goes back to the sample list. Your import log is kept."
            yes="Yes, forget it"
            keep="Keep it"
            onYes={forget}
          />
        </>
      ) : (
        <p>No list has been imported in this browser yet.</p>
      )}
      <p role="status" className="import__status" ref={messageRef} tabIndex={-1}>
        {message?.text}
      </p>
      {logProblem ? (
        <UnreadableLog problem={logProblem} onStartNewLog={startNewLog} />
      ) : log.entries.length > 0 ? (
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

/** The log is there but this app cannot read it: say why, let the person save it as it is, and let them start again. */
function UnreadableLog({ problem, onStartNewLog }: { problem: NonNullable<LibraryState["logProblem"]>; onStartNewLog: () => void }) {
  const { reason, text } = problem;
  return (
    <>
      <p>{reason} It is left as it is, and new imports are not added to it.</p>
      {text === null ? null : (
        <p>
          <button
            type="button"
            className="button"
            onClick={() => downloadText(`watch-later-import-log-as-stored-${new Date().toISOString().slice(0, 10)}.json`, text, "application/json")}
          >
            Download the log as it is
          </button>
        </p>
      )}
      <TwoStepButton
        label="Start a new log"
        question="Start a new log?"
        explanation="The log that cannot be read is removed from this browser. Download it first if you want to keep it."
        yes="Yes, start a new log"
        keep="Keep the old log"
        onYes={onStartNewLog}
      />
    </>
  );
}

interface TwoStepButtonProps {
  label: string;
  question: string;
  explanation: string;
  yes: string;
  keep: string;
  /** Called after the question closes; the caller says what happened (and takes focus with it). */
  onYes: () => void;
}

/**
 * A button that asks before it acts. Focus follows the person: the question opens on its "keep" button, and "keep"
 * hands focus back to the button that asked; after "yes" the caller moves focus to its message.
 */
function TwoStepButton({ label, question, explanation, yes, keep, onYes }: TwoStepButtonProps) {
  const [asking, setAsking] = useState(false);
  const askRef = useRef<HTMLButtonElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const backToAsk = useRef(false);
  useEffect(() => {
    if (asking) keepRef.current?.focus();
    else if (backToAsk.current) {
      backToAsk.current = false;
      askRef.current?.focus();
    }
  }, [asking]);

  if (!asking) {
    return (
      <button type="button" ref={askRef} className="button" onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  }
  return (
    <fieldset className="import__confirm">
      <legend>{question}</legend>
      <p>{explanation}</p>
      <button
        type="button"
        className="button button--primary"
        onClick={() => {
          setAsking(false);
          onYes();
        }}
      >
        {yes}
      </button>{" "}
      <button
        type="button"
        ref={keepRef}
        className="button"
        onClick={() => {
          backToAsk.current = true;
          setAsking(false);
        }}
      >
        {keep}
      </button>
    </fieldset>
  );
}

function formatWhen(iso: string): string {
  const time = new Date(iso);
  return Number.isNaN(time.getTime()) ? iso : time.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}
