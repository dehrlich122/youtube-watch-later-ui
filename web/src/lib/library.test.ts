import { FORMATS, GENRES, LABELS_VERSION, type Video } from "shared";
import { describe, expect, it } from "vitest";
import { sampleLibrary } from "../data/sample";
import {
  type Filters,
  GROUP_KEYS,
  type GroupKey,
  LENGTH_BUCKETS,
  SORT_KEYS,
  chipCounts,
  filterVideos,
  groupVideos,
  lengthBucket,
  MISSING_KEY,
  pickForMinutes,
  presentFields,
  sortVideos,
  totals,
  withCurrentLabels,
} from "./library";
import { T0, T1, deepFreeze, storedVideo } from "./importTestBuilders";

function video(over: Partial<Video> & { id: string }): Video {
  return {
    title: `Title ${over.id}`,
    channelName: "Channel A",
    channelId: "UC-a",
    lengthSeconds: 600,
    uploadedAt: "2024-01-01T00:00:00.000Z",
    firstSeenAt: "2024-06-01T00:00:00.000Z",
    genre: "Tech & Apps",
    subTopics: [],
    format: "Explainer",
    energy: "Medium",
    summary: "",
    viewCount: 0,
    watched: false,
    hidden: false,
    ...over,
  };
}

const NO_FILTERS: Filters = { genres: [], lengths: [], formats: [], channelIds: [], search: "", showWatched: false, showHidden: false };
const ids = (videos: Video[]) => videos.map((v) => v.id);
const all = sampleLibrary.videos;

describe("lengthBucket", () => {
  it("puts 299 s under 5 and 300 s in 5-20", () => {
    expect(lengthBucket(1)).toBe("under-5");
    expect(lengthBucket(299)).toBe("under-5");
    expect(lengthBucket(300)).toBe("5-20");
  });

  it("puts 1199 s in 5-20 and 1200 s in 20-60", () => {
    expect(lengthBucket(1199)).toBe("5-20");
    expect(lengthBucket(1200)).toBe("20-60");
  });

  it("puts 3599 s in 20-60 and 3600 s and above in over 60", () => {
    expect(lengthBucket(3599)).toBe("20-60");
    expect(lengthBucket(3600)).toBe("over-60");
    expect(lengthBucket(86400)).toBe("over-60");
  });
});

describe("filterVideos", () => {
  const a = video({ id: "a", genre: "History", format: "Essay", lengthSeconds: 100, channelId: "c1" });
  const b = video({ id: "b", genre: "Music & Relaxation", format: "Essay", lengthSeconds: 400, channelId: "c1" });
  const c = video({ id: "c", genre: "History", format: "Vlog", lengthSeconds: 400, channelId: "c2" });
  const d = video({ id: "d", genre: "Kids", format: "Review", lengthSeconds: 5000, channelId: "c3" });
  const list = [a, b, c, d];

  it("restricts nothing when every list is empty", () => {
    expect(filterVideos(list, NO_FILTERS)).toEqual(list);
  });

  it("matches any of the choices within one field", () => {
    expect(ids(filterVideos(list, { ...NO_FILTERS, genres: ["History", "Kids"] }))).toEqual(["a", "c", "d"]);
    expect(ids(filterVideos(list, { ...NO_FILTERS, lengths: ["under-5", "over-60"] }))).toEqual(["a", "d"]);
    expect(ids(filterVideos(list, { ...NO_FILTERS, formats: ["Vlog", "Review"] }))).toEqual(["c", "d"]);
    expect(ids(filterVideos(list, { ...NO_FILTERS, channelIds: ["c2", "c3"] }))).toEqual(["c", "d"]);
  });

  it("requires every field to match across fields", () => {
    const filters = { ...NO_FILTERS, genres: ["History" as const], lengths: ["5-20" as const] };
    expect(ids(filterVideos(list, filters))).toEqual(["c"]);
    expect(ids(filterVideos(list, { ...filters, formats: ["Essay"] }))).toEqual([]);
    expect(ids(filterVideos(list, { ...NO_FILTERS, genres: ["History"], channelIds: ["c1"] }))).toEqual(["a"]);
  });

  it("leaves out hidden videos unless showHidden is set", () => {
    const hidden = video({ id: "h", hidden: true });
    expect(filterVideos([hidden], NO_FILTERS)).toEqual([]);
    expect(filterVideos([a, hidden], { ...NO_FILTERS, genres: ["Tech & Apps"] })).toEqual([]);
    expect(ids(filterVideos([a, hidden], { ...NO_FILTERS, showHidden: true }))).toEqual(["a", "h"]);
  });

  it("leaves out watched videos unless showWatched is set, and adds them rather than showing only them", () => {
    const seen = video({ id: "w", watched: true });
    expect(ids(filterVideos([a, seen], NO_FILTERS))).toEqual(["a"]);
    expect(ids(filterVideos([a, seen], { ...NO_FILTERS, showWatched: true }))).toEqual(["a", "w"]);
  });

  it("needs both choices for a video that is watched and hidden", () => {
    const both = video({ id: "b", watched: true, hidden: true });
    expect(filterVideos([both], { ...NO_FILTERS, showWatched: true })).toEqual([]);
    expect(filterVideos([both], { ...NO_FILTERS, showHidden: true })).toEqual([]);
    expect(ids(filterVideos([both], { ...NO_FILTERS, showWatched: true, showHidden: true }))).toEqual(["b"]);
  });

  it("always leaves out unavailable videos, whatever is shown", () => {
    const gone = video({ id: "u", unavailable: true });
    expect(filterVideos([gone], { ...NO_FILTERS, showWatched: true, showHidden: true })).toEqual([]);
  });

  it("searches ignoring case, in the title or the channel name", () => {
    const x = video({ id: "x", title: "Quantum Computing Explained", channelName: "Some Lab" });
    const y = video({ id: "y", title: "Cats", channelName: "Quantum Cats" });
    const z = video({ id: "z", title: "Dogs", channelName: "Dog Show" });
    expect(ids(filterVideos([x, y, z], { ...NO_FILTERS, search: "QUANTUM" }))).toEqual(["x", "y"]);
    expect(ids(filterVideos([x, y, z], { ...NO_FILTERS, search: "dog" }))).toEqual(["z"]);
  });

  it("requires every search word, which may be split between title and channel", () => {
    const x = video({ id: "x", title: "Quantum Computing", channelName: "Some Lab" });
    const y = video({ id: "y", title: "Quantum Cats", channelName: "Other" });
    expect(ids(filterVideos([x, y], { ...NO_FILTERS, search: "quantum lab" }))).toEqual(["x"]);
    expect(ids(filterVideos([x, y], { ...NO_FILTERS, search: "quantum nothing" }))).toEqual([]);
  });

  it("trims the search and splits it on any whitespace", () => {
    const x = video({ id: "x", title: "Quantum Computing" });
    expect(ids(filterVideos([x], { ...NO_FILTERS, search: "  computing \t  quantum\n" }))).toEqual(["x"]);
  });

  it("treats a blank search as no search", () => {
    expect(filterVideos(list, { ...NO_FILTERS, search: "   \t " })).toEqual(list);
  });

  it("keeps the input order and does not change the input", () => {
    const input = [d, c, b, a];
    const copy = [...input];
    const result = filterVideos(input, { ...NO_FILTERS, lengths: ["5-20", "under-5"] });
    expect(ids(result)).toEqual(["c", "b", "a"]);
    expect(input).toEqual(copy);
    expect(result).not.toBe(input);
  });
});

describe("sortVideos", () => {
  const v1 = video({
    id: "1",
    title: "B",
    firstSeenAt: "2024-03-01T00:00:00.000Z",
    uploadedAt: "2022-01-01T00:00:00.000Z",
    lengthSeconds: 300,
  });
  const v2 = video({
    id: "2",
    title: "A",
    firstSeenAt: "2024-01-01T00:00:00.000Z",
    uploadedAt: "2023-01-01T00:00:00.000Z",
    lengthSeconds: 900,
  });
  const v3 = video({
    id: "3",
    title: "C",
    firstSeenAt: "2024-02-01T00:00:00.000Z",
    uploadedAt: "2021-01-01T00:00:00.000Z",
    lengthSeconds: 60,
  });
  const list = [v1, v2, v3];

  it("sorts newest saved first, and oldest saved first", () => {
    expect(ids(sortVideos(list, "saved-newest"))).toEqual(["1", "3", "2"]);
    expect(ids(sortVideos(list, "saved-oldest"))).toEqual(["2", "3", "1"]);
  });

  it("sorts newest upload first, and oldest upload first", () => {
    expect(ids(sortVideos(list, "uploaded-newest"))).toEqual(["2", "1", "3"]);
    expect(ids(sortVideos(list, "uploaded-oldest"))).toEqual(["3", "1", "2"]);
  });

  it("sorts shortest first, and longest first", () => {
    expect(ids(sortVideos(list, "shortest"))).toEqual(["3", "1", "2"]);
    expect(ids(sortVideos(list, "longest"))).toEqual(["2", "1", "3"]);
  });

  it("breaks ties by title, then by id, for every order", () => {
    const tied = [
      video({ id: "z", title: "Same" }),
      video({ id: "y", title: "Same" }),
      video({ id: "x", title: "Other" }),
      video({ id: "w", title: "Same" }),
    ];
    for (const key of SORT_KEYS) {
      expect(ids(sortVideos(tied, key))).toEqual(["x", "w", "y", "z"]);
    }
  });

  it("orders titles ignoring case and accents, with digits by value", () => {
    const titled = (title: string, id: string) => video({ id, title });
    const order = (titles: string[]) =>
      sortVideos(titles.map((t, i) => titled(t, String(i))), "shortest").map((v) => v.title);
    expect(order(["Zed", "aardvark"])).toEqual(["aardvark", "Zed"]);
    expect(order(["Fig", "Éclair", "Eagle"])).toEqual(["Eagle", "Éclair", "Fig"]);
    expect(order(["Part 10", "Part 2"])).toEqual(["Part 2", "Part 10"]);
    expect(order(["apple", "Apple"])).toEqual(order(["Apple", "apple"]));
  });

  it("gives the same result whatever the input order", () => {
    const same = [
      video({ id: "a", title: "T", lengthSeconds: 100 }),
      video({ id: "b", title: "T", lengthSeconds: 100 }),
      video({ id: "c", title: "S", lengthSeconds: 100 }),
      v1,
      v2,
    ];
    for (const key of SORT_KEYS) {
      const forward = ids(sortVideos(same, key));
      expect(ids(sortVideos([...same].reverse(), key))).toEqual(forward);
      expect(ids(sortVideos([same[3], same[0], same[4], same[2], same[1]], key))).toEqual(forward);
    }
  });

  it("returns a copy and leaves the input alone", () => {
    const input = [...list];
    const result = sortVideos(input, "shortest");
    expect(result).not.toBe(input);
    expect(input).toEqual(list);
    expect(sortVideos([], "longest")).toEqual([]);
  });
});

describe("groupVideos", () => {
  const long = video({ id: "l", genre: "History", format: "Essay", lengthSeconds: 4000, channelId: "c1", channelName: "Zed" });
  const mid = video({ id: "m", genre: "History", format: "Vlog", lengthSeconds: 600, channelId: "c1", channelName: "Zed" });
  const short = video({ id: "s", genre: "Music & Relaxation", format: "Vlog", lengthSeconds: 100, channelId: "c2", channelName: "Amy" });
  const list = [long, mid, short];

  it("returns no sections for an empty input, whatever the grouping", () => {
    for (const key of GROUP_KEYS) expect(groupVideos([], key)).toEqual([]);
  });

  it('gives one "all" section for "none"', () => {
    const [section, ...rest] = groupVideos(list, "none");
    expect(rest).toEqual([]);
    expect(section).toEqual({ key: "all", label: "All videos", videos: list, count: 3, totalSeconds: 4700 });
  });

  it("groups by genre with key, label, videos, count and total length", () => {
    expect(groupVideos(list, "genre")).toEqual([
      { key: "History", label: "History", videos: [long, mid], count: 2, totalSeconds: 4600 },
      { key: "Music & Relaxation", label: "Music & Relaxation", videos: [short], count: 1, totalSeconds: 100 },
    ]);
  });

  it("groups by format", () => {
    expect(groupVideos(list, "format")).toEqual([
      { key: "Vlog", label: "Vlog", videos: [mid, short], count: 2, totalSeconds: 700 },
      { key: "Essay", label: "Essay", videos: [long], count: 1, totalSeconds: 4000 },
    ]);
  });

  it("groups by channel, keyed by id and labelled by name", () => {
    expect(groupVideos(list, "channel")).toEqual([
      { key: "c1", label: "Zed", videos: [long, mid], count: 2, totalSeconds: 4600 },
      { key: "c2", label: "Amy", videos: [short], count: 1, totalSeconds: 100 },
    ]);
  });

  it("groups by length in bucket order, labelled as the chips are, even when a bigger section comes later", () => {
    const extra = [short, long, video({ id: "l2", lengthSeconds: 4000 }), video({ id: "l3", lengthSeconds: 5000 }), mid];
    expect(groupVideos(extra, "length").map((g) => [g.key, g.label, g.count])).toEqual([
      ["under-5", "<5", 1],
      ["5-20", "5–20", 1],
      ["over-60", "60+", 3],
    ]);
    expect(groupVideos(extra, "length").map((g) => g.key)).toEqual(LENGTH_BUCKETS.filter((b) => b !== "20-60"));
  });

  it("puts the largest genre, format and channel section first, ties by label", () => {
    const tie = [
      video({ id: "1", genre: "Travel & Places", format: "Vlog", channelId: "k2", channelName: "Beta" }),
      video({ id: "2", genre: "Music & Relaxation", format: "Essay", channelId: "k1", channelName: "Alpha" }),
      video({ id: "3", genre: "Kids", format: "Review", channelId: "k3", channelName: "Alpha" }),
      video({ id: "4", genre: "Kids", format: "Review", channelId: "k3", channelName: "Alpha" }),
    ];
    expect(groupVideos(tie, "genre").map((g) => g.key)).toEqual(["Kids", "Music & Relaxation", "Travel & Places"]);
    expect(groupVideos(tie, "format").map((g) => g.key)).toEqual(["Review", "Essay", "Vlog"]);
    expect(groupVideos(tie, "channel").map((g) => g.key)).toEqual(["k3", "k1", "k2"]);
  });

  it("orders channels with the same name and size by id", () => {
    const twins = [
      video({ id: "1", channelId: "k9", channelName: "Same" }),
      video({ id: "2", channelId: "k1", channelName: "Same" }),
    ];
    expect(groupVideos(twins, "channel").map((g) => g.key)).toEqual(["k1", "k9"]);
  });

  it("labels a channel with the name on its latest saved video, whatever the input order", () => {
    const older = video({ id: "o", channelId: "k1", channelName: "Old Name", firstSeenAt: "2024-01-01T00:00:00.000Z" });
    const newer = video({ id: "n", channelId: "k1", channelName: "New Name", firstSeenAt: "2024-05-01T00:00:00.000Z" });
    expect(groupVideos([older, newer], "channel")[0].label).toBe("New Name");
    expect(groupVideos([newer, older], "channel")[0].label).toBe("New Name");
    const a = video({ id: "a", channelId: "k2", channelName: "From A" });
    const b = video({ id: "b", channelId: "k2", channelName: "From B" });
    expect(groupVideos([a, b], "channel")[0].label).toBe("From B");
    expect(groupVideos([b, a], "channel")[0].label).toBe("From B");
  });

  it("keeps input order inside a section and never mutates the input", () => {
    const input = [short, mid, long];
    const copy = [...input];
    expect(groupVideos(input, "genre")[0].videos).toEqual([mid, long]);
    expect(input).toEqual(copy);
  });

  it("puts every sample video in exactly one section, for every grouping", () => {
    for (const key of GROUP_KEYS as readonly GroupKey[]) {
      const sections = groupVideos(all, key);
      expect(sections.every((s) => s.count > 0 && s.videos.length === s.count)).toBe(true);
      expect(sections.reduce((n, s) => n + s.count, 0)).toBe(all.length);
      expect(sections.reduce((n, s) => n + s.totalSeconds, 0)).toBe(totals(all).totalSeconds);
      expect(ids(sections.flatMap((s) => s.videos)).sort()).toEqual(ids(all).sort());
    }
  });
});

describe("totals", () => {
  it("counts the videos and adds up their length", () => {
    expect(totals([video({ id: "a", lengthSeconds: 100 }), video({ id: "b", lengthSeconds: 250 })])).toEqual({
      count: 2,
      totalSeconds: 350,
    });
  });

  it("is zero for no videos", () => {
    expect(totals([])).toEqual({ count: 0, totalSeconds: 0 });
  });
});

describe("chipCounts", () => {
  const a = video({ id: "a", genre: "History", format: "Essay", lengthSeconds: 100, channelId: "c1" });
  const b = video({ id: "b", genre: "History", format: "Vlog", lengthSeconds: 400, channelId: "c1" });
  const c = video({ id: "c", genre: "Music & Relaxation", format: "Vlog", lengthSeconds: 400, channelId: "c2" });
  const list = [a, b, c];

  it("has every genre, length bucket and format as a key, 0 where nothing matches", () => {
    const counts = chipCounts([], NO_FILTERS);
    expect(Object.keys(counts.genres)).toEqual([...GENRES]);
    expect(Object.keys(counts.lengths)).toEqual([...LENGTH_BUCKETS]);
    expect(Object.keys(counts.formats)).toEqual([...FORMATS]);
    expect(Object.values(counts.genres).every((n) => n === 0)).toBe(true);
    expect(Object.values(counts.lengths).every((n) => n === 0)).toBe(true);
    expect(Object.values(counts.formats).every((n) => n === 0)).toBe(true);
  });

  it("counts each chip over the whole list when nothing is filtered", () => {
    const counts = chipCounts(list, NO_FILTERS);
    expect(counts.genres.History).toBe(2);
    expect(counts.genres["Music & Relaxation"]).toBe(1);
    expect(counts.genres.Kids).toBe(0);
    expect(counts.lengths["under-5"]).toBe(1);
    expect(counts.lengths["5-20"]).toBe(2);
    expect(counts.formats.Vlog).toBe(2);
  });

  it("ignores a row's own filter but applies every other one", () => {
    const filters = { ...NO_FILTERS, genres: ["Music & Relaxation" as const], formats: ["Vlog" as const] };
    const counts = chipCounts(list, filters);
    // genre row: format filter applies (Vlog: b, c), genre filter does not
    expect(counts.genres.History).toBe(1);
    expect(counts.genres["Music & Relaxation"]).toBe(1);
    // format row: genre filter applies (Music & Relaxation: c), format filter does not
    expect(counts.formats.Vlog).toBe(1);
    expect(counts.formats.Essay).toBe(0);
    // length row: both apply (c)
    expect(counts.lengths["5-20"]).toBe(1);
    expect(counts.lengths["under-5"]).toBe(0);
  });

  it("counts a video of another format in the format row when it passes the genre filter", () => {
    const counts = chipCounts(list, { ...NO_FILTERS, genres: ["History"], formats: ["Vlog"] });
    expect(counts.formats.Essay).toBe(1);
    expect(counts.formats.Vlog).toBe(1);
  });

  it("ignores the length filter in the length row only", () => {
    const counts = chipCounts(list, { ...NO_FILTERS, lengths: ["under-5"] });
    expect(counts.lengths["5-20"]).toBe(2);
    expect(counts.genres.History).toBe(1);
    expect(counts.genres["Music & Relaxation"]).toBe(0);
    expect(counts.formats.Essay).toBe(1);
  });

  it("applies channel, search and watched filters to every row", () => {
    const seen = video({ id: "w", genre: "History", watched: true, channelId: "c1", title: "needle" });
    const withSeen = [...list, seen];
    expect(chipCounts(withSeen, { ...NO_FILTERS, channelIds: ["c2"] }).genres.History).toBe(0);
    expect(chipCounts(withSeen, { ...NO_FILTERS, search: "needle", showWatched: true }).genres.History).toBe(1);
    expect(chipCounts(withSeen, { ...NO_FILTERS, search: "needle" }).formats.Vlog).toBe(0);
    expect(chipCounts(withSeen, NO_FILTERS).genres.History).toBe(2);
    expect(chipCounts(withSeen, { ...NO_FILTERS, showWatched: true }).genres.History).toBe(3);
  });

  it("applies the channel, search and watched filters in the length row", () => {
    const base = { channelId: "c1", title: "needle", lengthSeconds: 100 };
    const rows = [
      video({ id: "p", ...base }),
      video({ id: "q", ...base, channelId: "c2" }),
      video({ id: "r", ...base, watched: true }),
      video({ id: "s", ...base, title: "other" }),
    ];
    const filters = { ...NO_FILTERS, channelIds: ["c1"], search: "needle" };
    expect(chipCounts(rows, filters).lengths["under-5"]).toBe(1);
  });

  it("counts hidden videos only when showHidden is set", () => {
    const hidden = video({ id: "h", genre: "History", hidden: true });
    expect(chipCounts([...list, hidden], { ...NO_FILTERS, showHidden: true }).genres.History).toBe(3);
  });

  it("does not count hidden videos by default", () => {
    const hidden = video({ id: "h", genre: "History", hidden: true });
    const counts = chipCounts([...list, hidden], NO_FILTERS);
    expect(counts.genres.History).toBe(2);
    expect(Object.values(counts.formats).reduce((n, v) => n + v, 0)).toBe(3);
  });

  it("matches the visible sample list when one chip is chosen", () => {
    const counts = chipCounts(all, NO_FILTERS);
    for (const genre of GENRES) {
      expect(counts.genres[genre]).toBe(filterVideos(all, { ...NO_FILTERS, genres: [genre] }).length);
    }
    for (const bucket of LENGTH_BUCKETS) {
      expect(counts.lengths[bucket]).toBe(filterVideos(all, { ...NO_FILTERS, lengths: [bucket] }).length);
    }
    for (const format of FORMATS) {
      expect(counts.formats[format]).toBe(filterVideos(all, { ...NO_FILTERS, formats: [format] }).length);
    }
  });
});

describe("pickForMinutes", () => {
  const v10 = video({ id: "10", title: "Ten", lengthSeconds: 600 });
  const v5 = video({ id: "5", title: "Five", lengthSeconds: 300 });
  const v20 = video({ id: "20", title: "Twenty", lengthSeconds: 1200 });
  const v3 = video({ id: "3", title: "Three", lengthSeconds: 180 });
  const list = [v10, v5, v20, v3];

  it("offers only videos no longer than N minutes, longest first", () => {
    expect(pickForMinutes(list, 10, 0)).toEqual({ video: v10, index: 0, of: 3 });
    expect(pickForMinutes(list, 10, 1)).toEqual({ video: v5, index: 1, of: 3 });
    expect(pickForMinutes(list, 10, 2)).toEqual({ video: v3, index: 2, of: 3 });
  });

  it("includes a video exactly N minutes long, and excludes one second more", () => {
    const edge = video({ id: "e", lengthSeconds: 601 });
    expect(pickForMinutes([edge, v10], 10, 0)).toEqual({ video: v10, index: 0, of: 1 });
    expect(pickForMinutes([edge], 10, 0)).toBeNull();
  });

  it("wraps the attempt around the candidates", () => {
    expect(pickForMinutes(list, 10, 3)?.video).toBe(v10);
    expect(pickForMinutes(list, 10, 4)?.index).toBe(1);
    expect(pickForMinutes(list, 10, 302)).toEqual({ video: v3, index: 2, of: 3 });
  });

  it("keeps a lone candidate on every attempt", () => {
    for (const attempt of [0, 1, 2, 7]) expect(pickForMinutes(list, 4, attempt)).toEqual({ video: v3, index: 0, of: 1 });
  });

  it("breaks length ties by title, then id", () => {
    const x = video({ id: "x", title: "Same", lengthSeconds: 500 });
    const y = video({ id: "y", title: "Same", lengthSeconds: 500 });
    const w = video({ id: "w", title: "Alpha", lengthSeconds: 500 });
    const picks = [0, 1, 2].map((attempt) => pickForMinutes([y, x, w], 10, attempt)?.video.id);
    expect(picks).toEqual(["w", "x", "y"]);
  });

  it("returns null when nothing fits", () => {
    expect(pickForMinutes(list, 2, 0)).toBeNull();
    expect(pickForMinutes([], 30, 0)).toBeNull();
  });

  it("returns null when minutes is not above zero", () => {
    expect(pickForMinutes(list, 0, 0)).toBeNull();
    expect(pickForMinutes(list, -5, 0)).toBeNull();
    expect(pickForMinutes(list, Number.NaN, 0)).toBeNull();
  });

  it("does not change its input", () => {
    const input = [...list];
    pickForMinutes(input, 30, 1);
    expect(input).toEqual(list);
  });

  it("copes with a negative attempt by counting back from the end", () => {
    expect(pickForMinutes(list, 10, -1)).toEqual({ video: v3, index: 2, of: 3 });
  });
});

// What an imported video looks like before it is classified: a title, usually a channel and a length, and nothing
// else (see `Video`). `storedVideo` is that bare record.
describe("videos with missing values", () => {
  const bare = (id: string, over: Partial<Video> = {}) => storedVideo(id, over);
  const full = (id: string, over: Partial<Video> = {}) => video({ id, ...over });
  const NAMED_ONLY = { channelName: "Named Only" };

  describe("presentFields", () => {
    it("is true for a field when any video in a mixed list has it", () => {
      const list = [bare("a"), bare("b", { genre: "Music & Relaxation" }), bare("c", { uploadedAt: T1 }), bare("d", { format: "Essay" })];
      expect(presentFields(list)).toEqual({ genre: true, format: true, uploadedAt: true, channel: false });
    });

    it("is false for every field when no video has any", () => {
      expect(presentFields([bare("a", { lengthSeconds: 60 }), bare("b")])).toEqual({
        genre: false,
        format: false,
        uploadedAt: false,
        channel: false,
      });
    });

    it("has no field for an empty list", () => {
      expect(presentFields([])).toEqual({ genre: false, format: false, uploadedAt: false, channel: false });
    });

    it("counts a channel known by name only, and one known by id only", () => {
      expect(presentFields([bare("a", NAMED_ONLY)]).channel).toBe(true);
      expect(presentFields([bare("a", { channelId: "UC-x" })]).channel).toBe(true);
    });

    it("counts hidden, watched and unavailable videos", () => {
      const list = [
        bare("a", { genre: "Music & Relaxation", hidden: true }),
        bare("b", { format: "Vlog", unavailable: true }),
        bare("c", { uploadedAt: T1, watched: true }),
        bare("d", { channelName: "X", hidden: true, unavailable: true }),
      ];
      expect(presentFields(list)).toEqual({ genre: true, format: true, uploadedAt: true, channel: true });
    });

    it("does not change its input", () => {
      const list = deepFreeze([bare("a"), bare("b", { genre: "Music & Relaxation" })]);
      expect(() => presentFields(list)).not.toThrow();
    });
  });

  describe("filterVideos", () => {
    const withAll = full("all", { genre: "History", format: "Essay", lengthSeconds: 600, channelId: "UC-a" });
    const bareOne = bare("bare");
    const list = [withAll, bareOne];

    it("never matches a genre chip for a video with no genre", () => {
      expect(ids(filterVideos(list, { ...NO_FILTERS, genres: ["History"] }))).toEqual(["all"]);
      expect(ids(filterVideos([bareOne], { ...NO_FILTERS, genres: ["History", "Music & Relaxation"] }))).toEqual([]);
    });

    it("never matches a format chip for a video with no format", () => {
      expect(ids(filterVideos(list, { ...NO_FILTERS, formats: ["Essay"] }))).toEqual(["all"]);
      expect(ids(filterVideos([bareOne], { ...NO_FILTERS, formats: ["Essay"] }))).toEqual([]);
    });

    it("never matches a length chip for a video with no length", () => {
      const noLength = bare("nl");
      for (const bucket of LENGTH_BUCKETS) {
        expect(ids(filterVideos([noLength], { ...NO_FILTERS, lengths: [bucket] }))).toEqual([]);
      }
      expect(ids(filterVideos([noLength], { ...NO_FILTERS, lengths: [...LENGTH_BUCKETS] }))).toEqual([]);
    });

    it("compares the channel key: id, else name, else the missing key", () => {
      const byId = bare("byId", { channelId: "UC-a", channelName: "A" });
      const byName = bare("byName", NAMED_ONLY);
      const nameAgain = bare("nameAgain", NAMED_ONLY);
      const none = bare("none");
      const everyone = [byId, byName, nameAgain, none];
      expect(ids(filterVideos(everyone, { ...NO_FILTERS, channelIds: ["UC-a"] }))).toEqual(["byId"]);
      expect(ids(filterVideos(everyone, { ...NO_FILTERS, channelIds: ["name:Named Only"] }))).toEqual(["byName", "nameAgain"]);
      expect(ids(filterVideos(everyone, { ...NO_FILTERS, channelIds: [MISSING_KEY] }))).toEqual(["none"]);
    });

    it("leaves out unavailable videos, even with no filter", () => {
      expect(ids(filterVideos([bare("a"), bare("gone", { unavailable: true })], NO_FILTERS))).toEqual(["a"]);
    });

    it("searches the title and the channel name, and a missing channel name counts as empty", () => {
      const noChannel = bare("nc", { title: "Moon landing" });
      const named = bare("n", { title: "Other", channelName: "Moon Base" });
      expect(ids(filterVideos([noChannel, named], { ...NO_FILTERS, search: "moon" }))).toEqual(["nc", "n"]);
      expect(ids(filterVideos([noChannel, named], { ...NO_FILTERS, search: "moon base" }))).toEqual(["n"]);
      expect(ids(filterVideos([noChannel], { ...NO_FILTERS, search: "undefined" }))).toEqual([]);
    });

    it("does not search the summary, so a missing one changes nothing", () => {
      const summarised = bare("s", { title: "Plain", summary: "about volcanoes" });
      const unsummarised = bare("u", { title: "Plain two" });
      expect(ids(filterVideos([summarised, unsummarised], { ...NO_FILTERS, search: "volcanoes" }))).toEqual([]);
      expect(ids(filterVideos([summarised, unsummarised], { ...NO_FILTERS, search: "plain" }))).toEqual(["s", "u"]);
    });

    it("does not search the sub-topics, so a missing list changes nothing", () => {
      const topical = bare("t", { title: "Plain", subTopics: ["volcanoes"] });
      const untopical = bare("n", { title: "Plain two" });
      expect(ids(filterVideos([topical, untopical], { ...NO_FILTERS, search: "volcanoes" }))).toEqual([]);
      expect(ids(filterVideos([topical, untopical], { ...NO_FILTERS, search: "plain" }))).toEqual(["t", "n"]);
    });
  });

  describe("sortVideos", () => {
    const early = full("early", { title: "B", uploadedAt: "2020-01-01T00:00:00.000Z", lengthSeconds: 100 });
    const late = full("late", { title: "C", uploadedAt: "2024-01-01T00:00:00.000Z", lengthSeconds: 900 });
    const noUpload1 = bare("u1", { title: "Zed", lengthSeconds: 500 });
    const noUpload2 = bare("u2", { title: "Alpha", lengthSeconds: 500 });
    const noLength1 = bare("l1", { title: "Yak" });
    const noLength2 = bare("l2", { title: "Ant" });

    it("puts videos with no upload date last in the newest-upload sort, in title order among themselves", () => {
      expect(ids(sortVideos([noUpload1, early, noUpload2, late], "uploaded-newest"))).toEqual(["late", "early", "u2", "u1"]);
    });

    it("puts videos with no upload date last in the oldest-upload sort too", () => {
      expect(ids(sortVideos([noUpload1, late, noUpload2, early], "uploaded-oldest"))).toEqual(["early", "late", "u2", "u1"]);
    });

    it("puts videos with no length last in the shortest sort, in title order among themselves", () => {
      expect(ids(sortVideos([noLength1, late, noLength2, early], "shortest"))).toEqual(["early", "late", "l2", "l1"]);
    });

    it("puts videos with no length last in the longest sort too", () => {
      expect(ids(sortVideos([noLength1, early, noLength2, late], "longest"))).toEqual(["late", "early", "l2", "l1"]);
    });

    it("gives the same result for a list of bare videos whatever the input order", () => {
      const list = [noUpload1, noUpload2, noLength1, noLength2];
      for (const sort of SORT_KEYS) {
        expect(ids(sortVideos([...list].reverse(), sort))).toEqual(ids(sortVideos(list, sort)));
      }
    });

    describe("the saved sorts and position", () => {
      const first = bare("p1", { title: "Zulu", position: 1, firstSeenAt: T1 });
      const second = bare("p2", { title: "Alpha", position: 2, firstSeenAt: T1 });
      const third = bare("p3", { title: "Mike", position: 3, firstSeenAt: T1 });
      const older = bare("old", { title: "Older", position: 1, firstSeenAt: T0 });

      it("puts videos with the same first-seen date in position order, not title order, in both directions", () => {
        expect(ids(sortVideos([third, first, second], "saved-newest"))).toEqual(["p1", "p2", "p3"]);
        expect(ids(sortVideos([third, first, second], "saved-oldest"))).toEqual(["p1", "p2", "p3"]);
      });

      it("still orders by first-seen date before position", () => {
        expect(ids(sortVideos([third, older, first], "saved-newest"))).toEqual(["p1", "p3", "old"]);
        expect(ids(sortVideos([third, older, first], "saved-oldest"))).toEqual(["old", "p1", "p3"]);
      });

      it("falls back to title order when neither video has a position", () => {
        const x = bare("x", { title: "Beta" });
        const y = bare("y", { title: "Alpha" });
        expect(ids(sortVideos([x, y], "saved-newest"))).toEqual(["y", "x"]);
      });

      it("puts a video without a position after those with one, whatever the input order", () => {
        const loose = bare("loose", { title: "Aardvark", firstSeenAt: T1 });
        expect(ids(sortVideos([loose, second, first], "saved-newest"))).toEqual(["p1", "p2", "loose"]);
        expect(ids(sortVideos([first, second, loose], "saved-newest"))).toEqual(["p1", "p2", "loose"]);
      });

      it("leaves the shortest sort to the title tie-break", () => {
        expect(ids(sortVideos([first, second, third], "shortest"))).toEqual(["p2", "p3", "p1"]);
      });
    });
  });

  describe("groupVideos", () => {
    const named = bare("named", { channelName: "Named", channelId: "UC-n", lengthSeconds: 100 });
    const nameOnly = bare("nameOnly", { channelName: "Solo", lengthSeconds: 700 });

    it("puts videos with no genre in a last section, 'No genre yet', whatever its size", () => {
      const list = [bare("g1"), bare("g2"), bare("g3", { genre: "Music & Relaxation" })];
      expect(groupVideos(list, "genre").map((s) => [s.key, s.label, s.count])).toEqual([
        ["Music & Relaxation", "Music & Relaxation", 1],
        [MISSING_KEY, "No genre yet", 2],
      ]);
    });

    it("puts videos with no format in a last section, 'No format yet'", () => {
      const list = [bare("f1"), bare("f2"), bare("f3", { format: "Vlog" })];
      expect(groupVideos(list, "format").map((s) => [s.key, s.label])).toEqual([
        ["Vlog", "Vlog"],
        [MISSING_KEY, "No format yet"],
      ]);
    });

    it("puts videos with no length in a last section, 'No length', after the buckets", () => {
      const list = [bare("n1"), bare("n2"), bare("n3"), bare("long", { lengthSeconds: 4000 }), bare("short", { lengthSeconds: 10 })];
      expect(groupVideos(list, "length").map((s) => [s.key, s.label, s.count])).toEqual([
        ["under-5", "<5", 1],
        ["over-60", "60+", 1],
        [MISSING_KEY, "No length", 3],
      ]);
    });

    it("puts videos with neither channel name nor id in a last section, 'No channel', whatever its size", () => {
      const list = [bare("n1"), bare("n2"), bare("n3"), named];
      expect(groupVideos(list, "channel").map((s) => [s.key, s.label, s.count])).toEqual([
        ["UC-n", "Named", 1],
        [MISSING_KEY, "No channel", 3],
      ]);
    });

    it("groups a channel known only by name together, under its name", () => {
      const again = bare("again", { channelName: "Solo" });
      expect(groupVideos([nameOnly, again, named], "channel").map((s) => [s.key, s.label, s.count])).toEqual([
        ["name:Solo", "Solo", 2],
        ["UC-n", "Named", 1],
      ]);
    });

    it("labels a channel known only by its id 'No channel'", () => {
      expect(groupVideos([bare("idOnly", { channelId: "UC-x" })], "channel").map((s) => [s.key, s.label])).toEqual([
        ["UC-x", "No channel"],
      ]);
    });

    it("counts a video with no length in its section but adds nothing to the section's total", () => {
      const [section] = groupVideos([named, bare("nl", { channelName: "Named", channelId: "UC-n" })], "channel");
      expect(section.count).toBe(2);
      expect(section.totalSeconds).toBe(100);
    });
  });

  describe("totals and chipCounts", () => {
    const list = [bare("a", { lengthSeconds: 100 }), bare("b"), bare("c", { lengthSeconds: 400 })];

    it("counts videos with no length but adds nothing to the total", () => {
      expect(totals(list)).toEqual({ count: 3, totalSeconds: 500 });
    });

    it("counts a video with no length, genre or format under no chip in that row", () => {
      const counts = chipCounts([...list, bare("g", { genre: "Music & Relaxation", format: "Vlog" })], NO_FILTERS);
      expect(counts.lengths).toEqual({ "under-5": 1, "5-20": 1, "20-60": 0, "over-60": 0 });
      expect(counts.genres["Music & Relaxation"]).toBe(1);
      expect(Object.values(counts.genres).reduce((x, y) => x + y, 0)).toBe(1);
      expect(counts.formats.Vlog).toBe(1);
      expect(Object.values(counts.formats).reduce((x, y) => x + y, 0)).toBe(1);
    });

    it("applies the other filters to a video with no length in the genre row", () => {
      const genred = bare("gl", { genre: "Music & Relaxation" });
      expect(chipCounts([genred], NO_FILTERS).genres["Music & Relaxation"]).toBe(1);
      expect(chipCounts([genred], { ...NO_FILTERS, lengths: ["5-20"] }).genres["Music & Relaxation"]).toBe(0);
    });

    it("never counts unavailable videos", () => {
      const gone = bare("gone", { lengthSeconds: 100, unavailable: true });
      expect(chipCounts([gone], NO_FILTERS).lengths["under-5"]).toBe(0);
    });

    it("QA-006: counts a genre or format outside the lists under no chip, and adds no key", () => {
      // "Gaming" and "Streaming" stand for labels from an older list that reached the counts.
      const stray = bare("stray", { genre: "Gaming" as never, format: "Streaming" as never, lengthSeconds: 100 });
      const counts = chipCounts([stray, bare("ok", { genre: "History", format: "Essay" })], NO_FILTERS);
      expect(Object.keys(counts.genres)).toEqual([...GENRES]);
      expect(Object.keys(counts.formats)).toEqual([...FORMATS]);
      expect(Object.values(counts.genres).every(Number.isInteger)).toBe(true);
      expect(Object.values(counts.formats).every(Number.isInteger)).toBe(true);
      expect(counts.genres.History).toBe(1);
      expect(counts.formats.Essay).toBe(1);
      expect(Object.values(counts.genres).reduce((x, y) => x + y, 0)).toBe(1);
      expect(Object.values(counts.formats).reduce((x, y) => x + y, 0)).toBe(1);
      expect(counts.lengths["under-5"]).toBe(1);
    });
  });

  describe("pickForMinutes", () => {
    it("never picks a video with no length, however long it is asked for", () => {
      const list = [bare("none"), bare("six", { lengthSeconds: 360 })];
      for (let attempt = 0; attempt < 4; attempt++) {
        expect(pickForMinutes(list, 100000, attempt)?.video.id).toBe("six");
      }
      expect(pickForMinutes(list, 100000, 0)).toMatchObject({ of: 1 });
    });

    it("returns null when no video has a length", () => {
      expect(pickForMinutes([bare("a"), bare("b")], 60, 0)).toBeNull();
    });
  });
});

describe("withCurrentLabels", () => {
  // Labelled under the list before QA-006: a `classification`, and no `labelsVersion` (which reads as version 1).
  const labelled = (id: string, over: Partial<Video> = {}) =>
    video({ id, classification: "done", genre: "Gaming" as never, subTopics: ["x"], format: "Vlog", energy: "Light", summary: "Old words.", ...over });

  it("takes the five labels off a video labelled under an older list, whether it is done or failed", () => {
    for (const classification of ["done", "failed"] as const) {
      const [result] = withCurrentLabels([labelled("a", { classification, labelsVersion: LABELS_VERSION - 1 })]);
      expect(result.genre).toBeUndefined();
      expect(result.subTopics).toBeUndefined();
      expect(result.format).toBeUndefined();
      expect(result.energy).toBeUndefined();
      expect(result.summary).toBeUndefined();
      for (const field of ["genre", "subTopics", "format", "energy", "summary"]) expect(field in result).toBe(false);
      expect(result.classification).toBe(classification);
      expect(result.title).toBe("Title a");
    }
  });

  it("does not change its input", () => {
    const input = deepFreeze([labelled("a")]);
    const result = withCurrentLabels(input);
    expect(result).not.toBe(input);
    expect(input[0].genre).toBe("Gaming");
  });

  it("returns the same objects for current-version, unlabelled and sample videos", () => {
    const current = labelled("c", { genre: "History", labelsVersion: LABELS_VERSION });
    const waiting = video({ id: "w" });
    const list = [current, waiting, ...all];
    const result = withCurrentLabels(list);
    expect(result).toBe(list);
    expect(result[0]).toBe(current);
  });

  it("copies only the old videos in a mixed list", () => {
    const current = labelled("c", { genre: "History", labelsVersion: LABELS_VERSION });
    const old = labelled("o");
    const result = withCurrentLabels([current, old]);
    expect(result[0]).toBe(current);
    expect(result[1]).not.toBe(old);
    expect(result[1].genre).toBeUndefined();
  });

  it("returns the same array for an empty list", () => {
    const empty: Video[] = [];
    expect(withCurrentLabels(empty)).toBe(empty);
  });

  it("makes an old-labelled video group under 'No genre yet' and count in no chip", () => {
    const result = withCurrentLabels([labelled("o")]);
    expect(groupVideos(result, "genre").map((g) => [g.key, g.label])).toEqual([[MISSING_KEY, "No genre yet"]]);
    expect(Object.values(chipCounts(result, NO_FILTERS).genres).every((n) => n === 0)).toBe(true);
    expect(Object.values(chipCounts(result, NO_FILTERS).formats).every((n) => n === 0)).toBe(true);
    expect(presentFields(result)).toMatchObject({ genre: false, format: false });
  });
});
