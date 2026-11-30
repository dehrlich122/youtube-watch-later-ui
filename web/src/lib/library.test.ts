import { FORMATS, GENRES, type Video } from "shared";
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
  pickForMinutes,
  sortVideos,
  totals,
} from "./library";

function video(over: Partial<Video> & { id: string }): Video {
  return {
    title: `Title ${over.id}`,
    channelName: "Channel A",
    channelId: "UC-a",
    lengthSeconds: 600,
    uploadedAt: "2024-01-01T00:00:00.000Z",
    firstSeenAt: "2024-06-01T00:00:00.000Z",
    genre: "Technology",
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

const NO_FILTERS: Filters = { genres: [], lengths: [], formats: [], channelIds: [], search: "", hideWatched: false };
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
  const b = video({ id: "b", genre: "Music", format: "Essay", lengthSeconds: 400, channelId: "c1" });
  const c = video({ id: "c", genre: "History", format: "Vlog", lengthSeconds: 400, channelId: "c2" });
  const d = video({ id: "d", genre: "Gaming", format: "Review", lengthSeconds: 5000, channelId: "c3" });
  const list = [a, b, c, d];

  it("restricts nothing when every list is empty", () => {
    expect(filterVideos(list, NO_FILTERS)).toEqual(list);
  });

  it("matches any of the choices within one field", () => {
    expect(ids(filterVideos(list, { ...NO_FILTERS, genres: ["History", "Gaming"] }))).toEqual(["a", "c", "d"]);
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

  it("always leaves out hidden videos", () => {
    const hidden = video({ id: "h", hidden: true });
    expect(filterVideos([hidden], NO_FILTERS)).toEqual([]);
    expect(filterVideos([a, hidden], { ...NO_FILTERS, genres: ["Technology"] })).toEqual([]);
  });

  it("leaves out watched videos only when hideWatched is set", () => {
    const seen = video({ id: "w", watched: true });
    expect(ids(filterVideos([a, seen], NO_FILTERS))).toEqual(["a", "w"]);
    expect(ids(filterVideos([a, seen], { ...NO_FILTERS, hideWatched: true }))).toEqual(["a"]);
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
  const short = video({ id: "s", genre: "Music", format: "Vlog", lengthSeconds: 100, channelId: "c2", channelName: "Amy" });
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
      { key: "Music", label: "Music", videos: [short], count: 1, totalSeconds: 100 },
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
      video({ id: "1", genre: "Travel", format: "Vlog", channelId: "k2", channelName: "Beta" }),
      video({ id: "2", genre: "Music", format: "Essay", channelId: "k1", channelName: "Alpha" }),
      video({ id: "3", genre: "Gaming", format: "Review", channelId: "k3", channelName: "Alpha" }),
      video({ id: "4", genre: "Gaming", format: "Review", channelId: "k3", channelName: "Alpha" }),
    ];
    expect(groupVideos(tie, "genre").map((g) => g.key)).toEqual(["Gaming", "Music", "Travel"]);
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
  const c = video({ id: "c", genre: "Music", format: "Vlog", lengthSeconds: 400, channelId: "c2" });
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
    expect(counts.genres.Music).toBe(1);
    expect(counts.genres.Gaming).toBe(0);
    expect(counts.lengths["under-5"]).toBe(1);
    expect(counts.lengths["5-20"]).toBe(2);
    expect(counts.formats.Vlog).toBe(2);
  });

  it("ignores a row's own filter but applies every other one", () => {
    const filters = { ...NO_FILTERS, genres: ["Music" as const], formats: ["Vlog" as const] };
    const counts = chipCounts(list, filters);
    // genre row: format filter applies (Vlog: b, c), genre filter does not
    expect(counts.genres.History).toBe(1);
    expect(counts.genres.Music).toBe(1);
    // format row: genre filter applies (Music: c), format filter does not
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
    expect(counts.genres.Music).toBe(0);
    expect(counts.formats.Essay).toBe(1);
  });

  it("applies channel, search and watched filters to every row", () => {
    const seen = video({ id: "w", genre: "History", watched: true, channelId: "c1", title: "needle" });
    const withSeen = [...list, seen];
    expect(chipCounts(withSeen, { ...NO_FILTERS, channelIds: ["c2"] }).genres.History).toBe(0);
    expect(chipCounts(withSeen, { ...NO_FILTERS, search: "needle" }).genres.History).toBe(1);
    expect(chipCounts(withSeen, { ...NO_FILTERS, search: "needle" }).formats.Vlog).toBe(0);
    expect(chipCounts(withSeen, { ...NO_FILTERS, hideWatched: true }).genres.History).toBe(2);
    expect(chipCounts(withSeen, NO_FILTERS).genres.History).toBe(3);
  });

  it("applies the channel, search and watched filters in the length row", () => {
    const base = { channelId: "c1", title: "needle", lengthSeconds: 100 };
    const rows = [
      video({ id: "p", ...base }),
      video({ id: "q", ...base, channelId: "c2" }),
      video({ id: "r", ...base, watched: true }),
      video({ id: "s", ...base, title: "other" }),
    ];
    const filters = { ...NO_FILTERS, channelIds: ["c1"], search: "needle", hideWatched: true };
    expect(chipCounts(rows, filters).lengths["under-5"]).toBe(1);
  });

  it("never counts hidden videos", () => {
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
