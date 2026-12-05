import type { Page } from "../lib/useHashPage";
import { PageLink } from "./PageLink";

/** Shown to a signed-in person whose account has never imported a list: no sample, and the way to the Import page. */
export function NoListYet({ onGo }: { onGo: (page: Page) => void }) {
  return (
    <div className="empty">
      <p className="empty__message">Your list is empty. Import your Watch Later list to see it here.</p>
      <p>
        <PageLink to="import" onGo={onGo} className="import__link">
          Import your Watch Later list
        </PageLink>
      </p>
    </div>
  );
}

export function EmptyState({ onClear }: { onClear: () => void }) {
  return (
    <div className="empty">
      <p className="empty__message">Nothing matches these filters</p>
      <button type="button" className="button" onClick={onClear}>
        Clear filters
      </button>
    </div>
  );
}
