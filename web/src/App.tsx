import { useCallback, useMemo, useState } from "react";
import type { Video } from "shared";
import { EmptyState } from "./components/EmptyState";
import { FilterPanel } from "./components/FilterPanel";
import { Header } from "./components/Header";
import { MinutesPicker } from "./components/MinutesPicker";
import { SearchBox } from "./components/SearchBox";
import { VideoGrid } from "./components/VideoGrid";
import { sampleLibrary } from "./data/sample";
import { chipCounts, filterVideos, groupVideos, pickForMinutes, sortVideos, totals } from "./lib/library";
import { useViewState } from "./lib/useViewState";
import { DEFAULT_VIEW_STATE, type ViewState } from "./lib/viewState";

export function App({ videos = sampleLibrary.videos }: { videos?: Video[] }) {
  const [state, setState] = useViewState();
  // Which candidate "Another" is on; any change to the view starts again from the first.
  const [attempt, setAttempt] = useState(0);

  const change = useCallback(
    (patch: Partial<ViewState>) => {
      setAttempt(0);
      setState((current) => ({ ...current, ...patch }));
    },
    [setState],
  );
  const clearFilters = useCallback(() => {
    setAttempt(0);
    setState(DEFAULT_VIEW_STATE);
  }, [setState]);

  const shown = useMemo(() => sortVideos(filterVideos(videos, state), state.sort), [videos, state]);
  const groups = useMemo(() => groupVideos(shown, state.group), [shown, state.group]);
  const counts = useMemo(() => chipCounts(videos, state), [videos, state]);
  const { count, totalSeconds } = totals(shown);
  const pick = state.minutes === null ? null : pickForMinutes(shown, state.minutes, attempt);

  return (
    <main className="page">
      <Header count={count} totalSeconds={totalSeconds} />
      <SearchBox value={state.search} onChange={(search) => change({ search })} />
      <FilterPanel state={state} counts={counts} onChange={change} />
      <MinutesPicker
        key={state.minutes === null ? "off" : "on"}
        minutes={state.minutes}
        pick={pick}
        onSuggest={(minutes) => change({ minutes })}
        onAnother={() => setAttempt((current) => current + 1)}
        onClear={() => change({ minutes: null })}
      />
      {count === 0 ? <EmptyState onClear={clearFilters} /> : <VideoGrid groups={groups} titled={state.group !== "none"} />}
    </main>
  );
}
