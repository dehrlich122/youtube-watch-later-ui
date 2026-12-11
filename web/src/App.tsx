import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Video } from "shared";
import { ActiveFilters } from "./components/ActiveFilters";
import { EmptyState, NoListYet } from "./components/EmptyState";
import { FilterPanel } from "./components/FilterPanel";
import { FilterSheet } from "./components/FilterSheet";
import { type AccountProps, Header } from "./components/Header";
import { ImportPage } from "./components/ImportPage";
import { MarkLine, useMarking } from "./components/MarkLine";
import { MinutesPicker } from "./components/MinutesPicker";
import { SearchBox } from "./components/SearchBox";
import { EnrichmentLine, LabellingLine, UnreachableNotice } from "./components/SyncLines";
import { VideoGrid } from "./components/VideoGrid";
import { sampleLibrary } from "./data/sample";
import { activeFilters } from "./lib/activeFilters";
import {
  chipCounts,
  filterVideos,
  groupVideos,
  pickForMinutes,
  presentFields,
  sortVideos,
  totals,
  withCurrentLabels,
} from "./lib/library";
import { resolveViewState } from "./lib/listView";
import { browserStore, type KeyValueStore } from "./lib/storage";
import { listView } from "./lib/syncWords";
import { type ImportStatus, useHandoff } from "./lib/useHandoff";
import { type Page, useHashPage } from "./lib/useHashPage";
import { useSession } from "./lib/useSession";
import { type SyncedLibrary, useSyncedLibrary } from "./lib/useSyncedLibrary";
import { useViewState } from "./lib/useViewState";
import { DEFAULT_VIEW_STATE, type ViewState } from "./lib/viewState";

interface AppProps {
  /** Overrides the list to browse (tests); by default the signed-in person's list, or the sample when signed out. */
  videos?: Video[];
  /** True when `videos` is an imported list rather than the sample: no "Sample data" banner, and cards link to YouTube. */
  imported?: boolean;
  /** Where the session and the copy of the list are kept; the browser's local storage when not given. */
  store?: KeyValueStore;
  /** The bookmarklet's `javascript:` text for this build (empty when there is none), shown on the Import page. */
  bookmarkletLink?: string;
  /** The Worker's address; empty (the default) means no sign-in is offered. */
  workerUrl?: string;
  /** Google's public Client ID for sign-in. */
  googleClientId?: string;
  /** What sign-in sends requests with (tests); the browser's `fetch` by default. */
  fetchFn?: typeof fetch;
  /** How Google's sign-in object is reached (tests); Google's own script by default. */
  loadGoogle?: AccountProps["loadGoogle"];
}

export function App({ videos, imported, store, bookmarkletLink = "", workerUrl = "", googleClientId = "", fetchFn, loadGoogle }: AppProps) {
  const [kept] = useState(() => store ?? browserStore());
  const session = useSession(kept, workerUrl, fetchFn);
  // The list a signed-in person sees is the Worker's. With no Worker address there is no sign-in, so nobody is signed in.
  const { state, token } = session;
  const sync = useSyncedLibrary({
    store: kept,
    baseUrl: workerUrl,
    session: workerUrl !== "" && state.kind === "signed-in" && token !== null ? { email: state.email, token } : null,
    fetchFn,
    onUnauthenticated: session.onUnauthenticated,
  });
  // No Worker (or no Client ID) means no sign-in at all: the header is as it was, and Google's script is never asked for.
  const account: AccountProps | undefined =
    workerUrl && googleClientId
      ? { state: session.state, clientId: googleClientId, onCredential: session.signIn, onSignOut: session.signOut, loadGoogle }
      : undefined;
  const [page, go] = useHashPage();
  // The hand-off and what it said live here, not on the Import page: a list that arrives while the list page is
  // showing is still taken, and the Import page shows the summary when the person gets there.
  const [status, setStatus] = useState<ImportStatus>({ kind: "idle" });
  // An accepted import stays until a newer list or the paste box replaces it: a late error or progress message
  // (the box closed on YouTube after the paste fallback, say) does not undo what was imported, nor one being saved.
  const showStatus = useCallback(
    (next: ImportStatus) =>
      setStatus((current) => ((next.kind === "progress" || next.kind === "error") && (isAccepted(current) || current.kind === "saving") ? current : next)),
    [],
  );
  useHandoff((value) => sync.receive(value, "tab"), showStatus);
  // The summary is about the signed-in person's list: once they are signed out (here or in another tab) it goes too.
  const signedIn = sync.load.kind !== "signed-out";
  useEffect(() => {
    if (!signedIn) setStatus((current) => (isAccepted(current) ? { kind: "idle" } : current));
  }, [signedIn]);
  const importPasted = async (text: string) => {
    setStatus({ kind: "saving" });
    setStatus({ kind: "done", outcome: await sync.receiveText(text) });
  };
  if (page === "import") {
    return <ImportPage bookmarkletLink={bookmarkletLink} sync={sync} status={status} onPaste={importPasted} onGo={go} store={kept} />;
  }
  const view = videos ? { kind: "list" as const } : listView(sync.load, sync.library);
  if (view.kind === "loading" || view.kind === "empty" || view.kind === "unavailable") {
    return <NoListPage view={view} sync={sync} onGo={go} account={account} />;
  }
  return (
    <ListPage
      videos={videos ?? sync.library?.videos ?? sampleLibrary.videos}
      imported={imported ?? view.kind === "list"}
      unreachable={view.kind === "list" ? view.unreachable : undefined}
      sync={sync}
      // Marking is for the signed-in person's own list: not the sample, and not a list a test passes in.
      markOwner={!videos && view.kind === "list" && state.kind === "signed-in" ? state.email : null}
      onGo={go}
      account={account}
    />
  );
}

function isAccepted(status: ImportStatus): boolean {
  return status.kind === "done" && status.outcome.ok;
}

type SyncProps = Pick<SyncedLibrary, "refresh" | "refreshing" | "enrichment" | "retryEnrichment" | "labelling" | "retryLabelling" | "mark">;

interface ListPageProps {
  videos: Video[];
  imported: boolean;
  /** Whose list this is when the cards may be marked watched or hidden; null when they may not. */
  markOwner: string | null;
  /** What the Worker said when it could not be reached (the list shown is then the copy). */
  unreachable?: string;
  sync: SyncProps;
  onGo: (page: Page) => void;
  account?: AccountProps;
}

interface NoListPageProps {
  view: { kind: "loading" | "empty" | "unavailable"; message?: string };
  sync: SyncProps;
  onGo: (page: Page) => void;
  account?: AccountProps;
}

/** What the signed-in person sees before there is a list to browse: it is loading, the account has none, or the Worker could not be asked. */
function NoListPage({ view, sync, onGo, account }: NoListPageProps) {
  return (
    <main className="page">
      <Header count={0} totalSeconds={0} sample={false} onGo={onGo} account={account} />
      {view.kind === "loading" ? (
        <p className="sync-status" role="status">
          Loading your list…
        </p>
      ) : null}
      {view.kind === "unavailable" ? <UnreachableNotice message={view.message ?? ""} busy={sync.refreshing} onRetry={() => void sync.refresh()} /> : null}
      {view.kind === "empty" ? <NoListYet onGo={onGo} /> : null}
    </main>
  );
}

function ListPage({ videos: stored, imported, markOwner, unreachable, sync, onGo, account }: ListPageProps) {
  const marking = useMarking(markOwner === null ? null : sync.mark, markOwner);
  // A video labelled under an older genre list shows as unlabelled until it is labelled again (QA-006).
  const videos = useMemo(() => withCurrentLabels(stored), [stored]);
  // What the person chose, as kept in the address bar; `state` is what this list can show of it.
  const [chosen, setState] = useViewState();
  const present = useMemo(() => presentFields(videos), [videos]);
  const state = useMemo(() => resolveViewState(chosen, present), [chosen, present]);
  // Which candidate "Another" is on; any change to the view starts again from the first.
  const [attempt, setAttempt] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);

  const change = useCallback(
    (patch: Partial<ViewState>) => {
      setAttempt(0);
      setState((current) => ({ ...current, ...patch }));
    },
    [setState],
  );
  // "Clear filters" removes what narrows the list; how it is shown (group, sort) and the picker's minutes stay.
  const clearFilters = useCallback(() => {
    setAttempt(0);
    setState((current) => ({
      ...DEFAULT_VIEW_STATE,
      group: current.group,
      sort: current.sort,
      minutes: current.minutes,
    }));
    // The button that was pressed leaves with the empty state, so the cursor goes to the search box instead.
    searchRef.current?.focus();
  }, [setState]);

  const shown = useMemo(() => sortVideos(filterVideos(videos, state), state.sort), [videos, state]);
  const groups = useMemo(() => groupVideos(shown, state.group), [shown, state.group]);
  const active = useMemo(() => activeFilters(state, videos), [state, videos]);
  const counts = useMemo(() => chipCounts(videos, state), [videos, state]);
  const { count, totalSeconds } = totals(shown);
  const pick = state.minutes === null ? null : pickForMinutes(shown, state.minutes, attempt);

  return (
    <main className="page">
      <Header count={count} totalSeconds={totalSeconds} sample={!imported} onGo={onGo} account={account} />
      {unreachable === undefined ? null : <UnreachableNotice message={unreachable} busy={sync.refreshing} onRetry={() => void sync.refresh()} />}
      <EnrichmentLine enrichment={sync.enrichment} onRetry={sync.retryEnrichment} />
      <LabellingLine labelling={sync.labelling} onRetry={sync.retryLabelling} />
      <MarkLine marking={marking} />
      <div className="toolbar">
        <SearchBox value={state.search} inputRef={searchRef} onChange={(search) => change({ search })} />
        <FilterSheet activeCount={active.length} resultCount={count} onClearAll={clearFilters}>
          <FilterPanel state={state} counts={counts} present={present} onChange={change} />
        </FilterSheet>
      </div>
      <ActiveFilters filters={active} onRemove={change} onClearAll={clearFilters} />
      <MinutesPicker
        minutes={state.minutes}
        pick={pick}
        imported={imported}
        onSuggest={(minutes) => change({ minutes })}
        onAnother={() => setAttempt((current) => current + 1)}
        onClear={() => change({ minutes: null })}
      />
      {count === 0 ? <EmptyState onClear={clearFilters} /> : <VideoGrid groups={groups} titled={state.group !== "none"} imported={imported} onMark={markOwner === null ? undefined : marking.mark} />}
    </main>
  );
}
