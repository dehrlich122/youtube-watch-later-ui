import { type RefObject, useEffect, useRef } from "react";
import type { ImportStatus } from "../lib/useHandoff";
import type { Page } from "../lib/useHashPage";
import { describeImport, shownVideoCount } from "../lib/receiveImport";
import { refusalWords } from "../lib/syncWords";
import { PageLink } from "./PageLink";

interface ImportStatusViewProps {
  status: ImportStatus;
  onGo: (page: Page) => void;
}

/** Progress while the list loads and is saved, then the summary or the error; focus moves to the summary or the error when it appears. */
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
        {progressText(status)}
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

function progressText(status: ImportStatus): string {
  if (status.kind === "saving") return "Saving your list…";
  if (status.kind !== "progress") return "";
  const count = status.loaded.toLocaleString("en-US");
  return status.total === undefined ? `Reading your list: ${count}` : `Reading your list: ${count} of ${status.total.toLocaleString("en-US")}`;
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
        <p>
          <PageLink to="list" onGo={onGo} className="import__link">
            See your list ({shownVideoCount(outcome.library)})
          </PageLink>
        </p>
      </section>
    );
  }
  const { heading, reasons, more, signIn } = refusalWords(outcome);
  return (
    <section className="import__outcome import__outcome--bad" ref={outcomeRef} tabIndex={-1} aria-labelledby="import-outcome">
      <h2 id="import-outcome">{heading}</h2>
      {signIn ? (
        <p>
          Sign in with Google on the list page, then run the bookmark again.{" "}
          <PageLink to="list" onGo={onGo} className="import__link">
            Go to the list page
          </PageLink>
        </p>
      ) : (
        <ul>
          {reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}
      {more > 0 ? <p>And {more} more.</p> : null}
    </section>
  );
}
