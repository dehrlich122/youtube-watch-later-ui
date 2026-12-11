import type { Video } from "shared";
import { describe, expect, it } from "vitest";
import { activeFilters } from "./activeFilters";
import { genreColorVar } from "./genreColor";
import { MISSING_KEY, MISSING_LABELS } from "./library";
import { DEFAULT_VIEW_STATE, type ViewState } from "./viewState";

const named = { id: "a", title: "A", channelId: "UC1", channelName: "Some Channel", lengthSeconds: 60 } as Video;

const ALL_ON: ViewState = {
  ...DEFAULT_VIEW_STATE,
  genres: ["History", "Comedy"],
  lengths: ["5-20", "under-5"],
  formats: ["Essay"],
  channelIds: ["UC1", "UC-nobody", MISSING_KEY],
  showWatched: true,
  showHidden: true,
};

describe("activeFilters", () => {
  it("is empty when nothing is on, and search text alone is not a filter", () => {
    expect(activeFilters(DEFAULT_VIEW_STATE, [named])).toEqual([]);
    expect(activeFilters({ ...DEFAULT_VIEW_STATE, search: "cats" }, [named])).toEqual([]);
  });

  it("lists genres, lengths, formats, channels, watched, hidden, each in the order chosen", () => {
    expect(activeFilters(ALL_ON, [named]).map((f) => f.key)).toEqual([
      "genre:History",
      "genre:Comedy",
      "length:5-20",
      "length:under-5",
      "format:Essay",
      "channel:UC1",
      "channel:UC-nobody",
      `channel:${MISSING_KEY}`,
      "watched",
      "hidden",
    ]);
  });

  it("words each chip and its remove button", () => {
    const [history, , fiveTwenty, , essay, channel, unknown, missing, watched, hidden] = activeFilters(ALL_ON, [named]);
    expect(history).toMatchObject({ label: "History", removeLabel: "Remove filter History", colorVar: genreColorVar("History") });
    expect(fiveTwenty).toMatchObject({ label: "5–20", removeLabel: "Remove filter 5–20" });
    expect(fiveTwenty.colorVar).toBeUndefined();
    expect(essay).toMatchObject({ label: "Essay", removeLabel: "Remove filter Essay" });
    expect(channel).toMatchObject({ label: "Channel: Some Channel", removeLabel: "Remove channel filter Some Channel" });
    expect(unknown).toMatchObject({ label: "Channel: UC-nobody", removeLabel: "Remove channel filter UC-nobody" });
    expect(missing.label).toBe(`Channel: ${MISSING_LABELS.channel}`);
    expect(watched).toMatchObject({ label: "Watched shown", removeLabel: "Remove filter Watched shown" });
    expect(hidden).toMatchObject({ label: "Hidden shown", removeLabel: "Remove filter Hidden shown" });
  });

  it("each remove patch switches off that one choice and leaves the rest", () => {
    for (const filter of activeFilters(ALL_ON, [named])) {
      const after = { ...ALL_ON, ...filter.remove };
      const remaining = activeFilters(after, [named]).map((f) => f.key);
      expect(remaining).toEqual(activeFilters(ALL_ON, [named]).map((f) => f.key).filter((key) => key !== filter.key));
    }
  });
});
