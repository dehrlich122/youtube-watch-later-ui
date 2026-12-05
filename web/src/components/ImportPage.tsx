import { useEffect, useRef, useState } from "react";
import type { KeyValueStore } from "../lib/storage";
import type { ImportStatus } from "../lib/useHandoff";
import type { Page } from "../lib/useHashPage";
import type { SyncedLibrary } from "../lib/useSyncedLibrary";
import { ImportStatusView } from "./ImportStatusView";
import { ImportStored } from "./ImportStored";
import { OldData } from "./OldData";
import { PageLink } from "./PageLink";
import { EnrichmentLine, LabellingLine } from "./SyncLines";

interface ImportPageProps {
  /** The `javascript:` text of the bookmarklet for this build; empty when the build has none. */
  bookmarkletLink: string;
  /** The signed-in person's list as the Worker has it (or nothing, signed out). */
  sync: Pick<SyncedLibrary, "library" | "load" | "enrichment" | "retryEnrichment" | "labelling" | "retryLabelling" | "fetchLog">;
  /** How the import stands; the app listens for the list, so this page only shows it. */
  status: ImportStatus;
  /** Imports the paste box's text. */
  onPaste: (text: string) => void;
  onGo: (page: Page) => void;
  /** The browser's storage, where the earlier version left its list and log. */
  store: KeyValueStore;
}

export function ImportPage({ bookmarkletLink, sync, status, onPaste, onGo, store }: ImportPageProps) {
  const [pasted, setPasted] = useState("");
  const signedIn = sync.load.kind !== "signed-out";

  return (
    <main className="page import">
      <header className="header">
        <h1 className="header__title">Import your Watch Later list</h1>
        <PageLink to="list" onGo={onGo} className="header__link">
          Back to the list
        </PageLink>
      </header>
      <p>
        YouTube does not let other sites read your Watch Later list, so this app gets it from your own browser. A bookmark on your
        bookmarks bar copies the list from YouTube and hands it to this page. Your list is kept with your account, so it is there on your other devices.
      </p>
      {signedIn ? null : (
        <p>
          Importing needs sign-in.{" "}
          <PageLink to="list" onGo={onGo} className="import__link">
            Sign in on the list page
          </PageLink>
        </p>
      )}

      <section className="import__section" aria-labelledby="import-how">
        <h2 id="import-how">How to import</h2>
        <BookmarkLink link={bookmarkletLink} />
        <ol>
          <li>Drag the link above to your browser's bookmarks bar. Do not click it here.</li>
          <li>On a computer, open your Watch Later list on YouTube.</li>
          <li>Click the "Import Watch Later" bookmark. This page opens in a new tab.</li>
          <li>Wait while the list loads. A long list can take a minute.</li>
        </ol>
      </section>

      <ImportStatusView status={status} onGo={onGo} />
      <EnrichmentLine enrichment={sync.enrichment} onRetry={sync.retryEnrichment} />
      <LabellingLine labelling={sync.labelling} onRetry={sync.retryLabelling} />

      <section className="import__section" aria-labelledby="import-paste">
        <h2 id="import-paste">If the bookmark said it copied the list</h2>
        <p>Some browsers block the new tab. Then the bookmark copies the list instead. Paste it here.</p>
        <label className="field">
          <span className="field__label">Copied list</span>
          <textarea className="field__control" rows={4} value={pasted} onChange={(event) => setPasted(event.target.value)} />
        </label>
        <p>
          <button type="button" className="button button--primary" onClick={() => onPaste(pasted)}>
            Import pasted list
          </button>
        </p>
      </section>

      <ImportStored library={sync.library} signedIn={signedIn} loading={sync.load.kind === "loading"} onFetchLog={sync.fetchLog} />

      <OldData store={store} />
    </main>
  );
}

/** The bookmarklet as a link to drag. React refuses a `javascript:` href, so it is set on the element after it mounts. */
function BookmarkLink({ link }: { link: string }) {
  const anchor = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const element = anchor.current;
    if (link === "" || !element) return;
    element.setAttribute("href", link);
    // A click on this page does nothing: the link is for dragging to the bookmarks bar.
    const ignore = (event: Event) => event.preventDefault();
    element.addEventListener("click", ignore);
    return () => element.removeEventListener("click", ignore);
  }, [link]);
  if (link === "") return <p>The bookmark link is not available in this build.</p>;
  return (
    <p>
      {/* The href here is a stand-in for the first instant; the effect above replaces it. */}
      <a ref={anchor} href="#import" className="button button--primary import__bookmark">
        Import Watch Later
      </a>
    </p>
  );
}
