import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Video } from "shared";
import { EmptyState } from "./components/EmptyState";
import { FilterPanel } from "./components/FilterPanel";
import { type AccountProps, Header } from "./components/Header";
import { ImportPage } from "./components/ImportPage";
import { MinutesPicker } from "./components/MinutesPicker";
import { SearchBox } from "./components/SearchBox";
import { VideoGrid } from "./components/VideoGrid";
import { sampleLibrary } from "./data/sample";
import {
  chipCounts,
  filterVideos,
  groupVideos,
  pickForMinutes,
  presentFields,
  sortVideos,
  totals,
} from "./lib/library";
import { resolveViewState } from "./lib/listView";
import type { KeyValueStore } from "./lib/storage";
import { type ImportStatus, useHandoff } from "./lib/useHandoff";
import { type Page, useHashPage } from "./lib/useHashPage";
import { browserStore, useLibrary } from "./lib/useLibrary";
import { useSession } from "./lib/useSession";
import { useViewState } from "./lib/useViewState";
import { DEFAULT_VIEW_STATE, type ViewState } from "./lib/viewState";

interface AppProps {
  /** Overrides the list to browse (tests); by default the stored list, or the sample when there is none. */
  videos?: Video[];
  /** True when `videos` is an imported list rather than the sample: no "Sample data" banner, and cards link to YouTube. */
  imported?: boolean;
  /** Where the list is kept; the browser's local storage when not given. */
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
  const library = useLibrary(kept);
  const session = useSession(kept, workerUrl, fetchFn);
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
  // (the box closed on YouTube after the paste fallback, say) does not undo what was imported.
  const showStatus = useCallback(
    (next: ImportStatus) => setStatus((current) => (next.kind !== "done" && isAccepted(current) ? current : next)),
    [],
  );
  useHandoff((value) => library.receive(value, "tab"), showStatus);
  // The summary is about the stored list: once that list is gone (forgotten here or in another tab) it goes too.
  const stored = library.library !== null;
  useEffect(() => {
    if (!stored) setStatus((current) => (isAccepted(current) ? { kind: "idle" } : current));
  }, [stored]);
  const importPasted = (text: string) => setStatus({ kind: "done", outcome: library.receiveText(text) });
  if (page === "import") {
    return <ImportPage bookmarkletLink={bookmarkletLink} store={library} status={status} onPaste={importPasted} onGo={go} />;
  }
  return (
    <ListPage
      videos={videos ?? library.library?.videos ?? sampleLibrary.videos}
      imported={imported ?? library.library !== null}
      notice={library.unreadable === null ? undefined : `The saved list could not be read, so the sample is shown. ${library.unreadable}`}
      onGo={go}
      account={account}
    />
  );
}

function isAccepted(status: ImportStatus): boolean {
  return status.kind === "done" && status.outcome.ok;
}

interface ListPageProps {
  videos: Video[];
  imported: boolean;
  /** A line under the header, e.g. that the saved list could not be read. */
  notice?: string;
  onGo: (page: Page) => void;
  account?: AccountProps;
}

function ListPage({ videos, imported, notice, onGo, account }: ListPageProps) {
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
  const counts = useMemo(() => chipCounts(videos, state), [videos, state]);
  const { count, totalSeconds } = totals(shown);
  const pick = state.minutes === null ? null : pickForMinutes(shown, state.minutes, attempt);

  return (
    <main className="page">
      <Header count={count} totalSeconds={totalSeconds} sample={!imported} onGo={onGo} account={account} />
      {notice ? <p className="notice">{notice}</p> : null}
      <SearchBox value={state.search} inputRef={searchRef} onChange={(search) => change({ search })} />
      <FilterPanel state={state} counts={counts} videos={videos} present={present} onChange={change} />
      <MinutesPicker
        minutes={state.minutes}
        pick={pick}
        imported={imported}
        onSuggest={(minutes) => change({ minutes })}
        onAnother={() => setAttempt((current) => current + 1)}
        onClear={() => change({ minutes: null })}
      />
      {count === 0 ? <EmptyState onClear={clearFilters} /> : <VideoGrid groups={groups} titled={state.group !== "none"} imported={imported} />}
    </main>
  );
}
