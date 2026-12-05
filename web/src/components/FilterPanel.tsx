import { FORMATS, GENRES, type Format, type Video } from "shared";
import { genreColorVar } from "../lib/genreColor";
import {
  type ChipCounts,
  GROUP_LABELS,
  LENGTH_BUCKET_LABELS,
  LENGTH_BUCKETS,
  type PresentFields,
  SORT_LABELS,
} from "../lib/library";
import { availableGroups, availableSorts, missingFieldsNote } from "../lib/listView";
import type { ViewState } from "../lib/viewState";
import { ChannelChips } from "./ChannelChips";
import { ChipRow } from "./ChipRow";
import { SelectField } from "./SelectField";

interface FilterPanelProps {
  state: ViewState;
  counts: ChipCounts;
  /** Where the names of the channels in `state.channelIds` come from. */
  videos: Video[];
  /** Which fields the list has; a control for a field no video has is left out (M2 decision 1 a). */
  present: PresentFields;
  onChange: (patch: Partial<ViewState>) => void;
}

const SEVERAL_FORMATS = "several";

export function FilterPanel({ state, counts, videos, present, onChange }: FilterPanelProps) {
  const formatOptions = [
    { value: "", label: "Any format" },
    ...FORMATS.map((format) => ({ value: format, label: `${format} (${counts.formats[format]})` })),
    ...(state.formats.length > 1 ? [{ value: SEVERAL_FORMATS, label: "Several formats", disabled: true }] : []),
  ];
  const formatValue = state.formats.length > 1 ? SEVERAL_FORMATS : (state.formats[0] ?? "");
  const note = missingFieldsNote(present);

  return (
    <div className="filters">
      {present.genre ? (
        <ChipRow
          label="Genre"
          allLabel="All"
          options={GENRES.map((genre) => ({
            value: genre,
            label: genre,
            count: counts.genres[genre],
            colorVar: genreColorVar(genre),
          }))}
          selected={state.genres}
          onChange={(genres) => onChange({ genres })}
        />
      ) : null}
      <ChipRow
        label="Length"
        allLabel="Any"
        options={LENGTH_BUCKETS.map((bucket) => ({
          value: bucket,
          label: LENGTH_BUCKET_LABELS[bucket],
          count: counts.lengths[bucket],
        }))}
        selected={state.lengths}
        onChange={(lengths) => onChange({ lengths })}
      />
      <ChannelChips
        channelIds={state.channelIds}
        videos={videos}
        onRemove={(id) => onChange({ channelIds: state.channelIds.filter((channelId) => channelId !== id) })}
      />
      <div className="controls">
        {present.format ? (
          <SelectField
            label="Format"
            value={formatValue}
            options={formatOptions}
            onChange={(value) => onChange({ formats: value === "" ? [] : [value as Format] })}
          />
        ) : null}
        <SelectField
          label="Group by"
          value={state.group}
          options={availableGroups(present).map((key) => ({ value: key, label: GROUP_LABELS[key] }))}
          onChange={(value) => onChange({ group: value as ViewState["group"] })}
        />
        <SelectField
          label="Sort"
          value={state.sort}
          options={availableSorts(present).map((key) => ({ value: key, label: SORT_LABELS[key] }))}
          onChange={(value) => onChange({ sort: value as ViewState["sort"] })}
        />
        <label className="check">
          <input
            type="checkbox"
            checked={state.showWatched}
            onChange={(event) => onChange({ showWatched: event.target.checked })}
          />
          Show watched
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={state.showHidden}
            onChange={(event) => onChange({ showHidden: event.target.checked })}
          />
          Show hidden
        </label>
      </div>
      {note ? <p className="filters__note">{note}</p> : null}
    </div>
  );
}
