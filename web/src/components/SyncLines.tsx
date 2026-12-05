import type { SyncedLibrary } from "../lib/useSyncedLibrary";
import { enrichmentFailure, enrichmentProgress } from "../lib/syncWords";

interface EnrichmentLineProps {
  enrichment: SyncedLibrary["enrichment"];
  onRetry: () => void;
}

/**
 * "Getting details: 1,250 of 3,000" while YouTube's details arrive, or the failure with a "Try again" button. Shared by
 * both pages. The live region is there before anything is said (and hidden while it is empty), so the words are announced.
 */
export function EnrichmentLine({ enrichment, onRetry }: EnrichmentLineProps) {
  const progress = enrichmentProgress(enrichment);
  const failure = enrichmentFailure(enrichment);
  return (
    <div className="sync-line" aria-live="polite">
      {progress === null ? null : <p>{progress}</p>}
      {failure === null ? null : (
        <p>
          {failure}{" "}
          <button type="button" className="button" onClick={onRetry}>
            Try again
          </button>
        </p>
      )}
    </div>
  );
}

interface UnreachableNoticeProps {
  /** What the Worker's failure said. */
  message: string;
  /** True while a request for the list is in flight. */
  busy: boolean;
  onRetry: () => void;
}

/** The Worker could not be reached: its message, and a way to ask again. */
export function UnreachableNotice({ message, busy, onRetry }: UnreachableNoticeProps) {
  return (
    <p className="notice" role="status">
      {message}{" "}
      <button type="button" className="button" disabled={busy} onClick={onRetry}>
        Try again
      </button>
    </p>
  );
}
