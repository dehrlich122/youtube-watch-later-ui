import { type RefObject, useEffect, useRef } from "react";
import type { ImportStatus } from "../lib/useHandoff";
import type { Page } from "../lib/useHashPage";
import { describeImport, shownVideoCount } from "../lib/receiveImport";
import { PageLink } from "./PageLink";

/** How many of the checker's reasons the page lists; the rest are counted. */
const REASONS_SHOWN = 3;

interface ImportStatusViewProps {
  status: ImportStatus;
  onGo: (page: Page) => void;
}

/** Progress while the list loads, then the summary or the error; focus moves to the summary or the error when it appears. */
export function ImportStatusView({ status, onGo }: ImportStatusViewProps) {
  const outcomeRef = useRef<HTMLElement>(null);
  // Each new status is a new object, so a second refusal moves focus again. The status already there when this page
  // opened arrived earlier and is not announced again.
  const seen = useRef(status);
  useEffect(() => {
    if (status === seen.current) return;
    seen.current = status;
    if (status.kind === "error" || status.kind === "done") outcomeRef.current?.focus();
  }, [status]);

  return (
    <>
      <p className="import__progress" aria-live="polite">
        {status.kind === "progress" ? progressText(status.loaded, status.total) : ""}
      </p>
      {status.kind === "error" ? (
        <section className="import__outcome import__outcome--bad" ref={outcomeRef} tabIndex={-1} aria-labelledby="import-outcome">
          <h2 id="import-outcome">Your list was not read</h2>
          <p>{status.message}</p>
        </section>
      ) : null}
      {status.kind === "done" ? <Outcome status={status} onGo={onGo} outcomeRef={outcomeRef} /> : null}
    </>
  );
}

function progressText(loaded: number, total: number | undefined): string {
  const count = loaded.toLocaleString("en-US");
  return total === undefined ? `Reading your list: ${count}` : `Reading your list: ${count} of ${total.toLocaleString("en-US")}`;
}

function Outcome({
  status,
  onGo,
  outcomeRef,
}: {
  status: Extract<ImportStatus, { kind: "done" }>;
  onGo: (page: Page) => void;
  outcomeRef: RefObject<HTMLElement | null>;
}) {
  const { outcome } = status;
  if (outcome.ok) {
    return (
      <section className="import__outcome" ref={outcomeRef} tabIndex={-1} aria-labelledby="import-outcome">
        <h2 id="import-outcome">Your list is imported</h2>
        <ul>
          {describeImport(outcome.summary, outcome.first).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        {outcome.logUnreadable ? (
          <p>The import log could not be read, so this import was not added to it.</p>
        ) : outcome.logSaved ? null : (
          <p>The import log could not be saved in this browser, so this import is missing from it.</p>
        )}
        <p>
          <PageLink to="list" onGo={onGo} className="import__link">
            See your list ({shownVideoCount(outcome.library)})
          </PageLink>
        </p>
      </section>
    );
  }
  const shown = outcome.reasons.slice(0, REASONS_SHOWN);
  const more = outcome.reasons.length - shown.length;
  return (
    <section className="import__outcome import__outcome--bad" ref={outcomeRef} tabIndex={-1} aria-labelledby="import-outcome">
      <h2 id="import-outcome">{outcome.kind === "not-saved" ? "Your list was not saved" : "That list could not be read"}</h2>
      <ul>
        {shown.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
      {more > 0 ? <p>And {more} more.</p> : null}
    </section>
  );
}
