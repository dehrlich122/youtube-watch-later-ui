import { FORMATS, GENRES } from "shared";
import { describe, expect, it } from "vitest";
import { GROUP_KEYS, LENGTH_BUCKETS, SORT_KEYS } from "./library";
import { DEFAULT_VIEW_STATE, type ViewState, decodeViewState, encodeViewState, isValidMinutes } from "./viewState";

const state = (over: Partial<ViewState>): ViewState => ({ ...DEFAULT_VIEW_STATE, ...over });

describe("encodeViewState", () => {
  it("encodes the default state to an empty string", () => {
    expect(encodeViewState(DEFAULT_VIEW_STATE)).toBe("");
  });

  it("leaves out every field that equals its default", () => {
    expect(encodeViewState(state({ group: "genre", sort: "saved-newest", search: "", minutes: null }))).toBe("");
    expect(encodeViewState(state({ showWatched: false, showHidden: false }))).toBe("");
  });

  it("writes group, sort, minutes and watched when they differ", () => {
    expect(encodeViewState(state({ group: "none" }))).toBe("group=none");
    expect(encodeViewState(state({ sort: "longest" }))).toBe("sort=longest");
    expect(encodeViewState(state({ minutes: 45 }))).toBe("minutes=45");
    expect(encodeViewState(state({ showWatched: true }))).toBe("watched=show");
    expect(encodeViewState(state({ showHidden: true }))).toBe("hidden=show");
    expect(encodeViewState(state({ showWatched: true, showHidden: true }))).toBe("watched=show&hidden=show");
  });

  it("repeats a choice field once per choice, in the order chosen", () => {
    expect(encodeViewState(state({ genres: ["Music & Relaxation", "History"] }))).toBe("genre=Music+%26+Relaxation&genre=History");
    expect(encodeViewState(state({ lengths: ["over-60", "under-5"] }))).toBe("length=over-60&length=under-5");
    expect(encodeViewState(state({ channelIds: ["UCb", "UCa"] }))).toBe("channel=UCb&channel=UCa");
  });

  it("writes the parameters in the documented order", () => {
    const full = state({
      genres: ["Kids"],
      lengths: ["5-20"],
      formats: ["Vlog"],
      channelIds: ["UC1"],
      search: "cats",
      showWatched: true,
      showHidden: true,
      group: "channel",
      sort: "shortest",
      minutes: 30,
    });
    expect(encodeViewState(full)).toBe(
      "genre=Kids&length=5-20&format=Vlog&channel=UC1&q=cats&watched=show&hidden=show&group=channel&sort=shortest&minutes=30",
    );
  });

  it("encodes values as URLSearchParams does", () => {
    expect(encodeViewState(state({ genres: ["Math & Data"] }))).toBe("genre=Math+%26+Data");
    expect(encodeViewState(state({ search: "a b&c=d" }))).toBe("q=a+b%26c%3Dd");
  });
});

describe("decodeViewState", () => {
  it("decodes an empty string to the default state", () => {
    expect(decodeViewState("")).toEqual(DEFAULT_VIEW_STATE);
    expect(decodeViewState("?")).toEqual(DEFAULT_VIEW_STATE);
  });

  it("accepts a leading question mark", () => {
    expect(decodeViewState("?group=none&sort=longest")).toEqual(state({ group: "none", sort: "longest" }));
    expect(decodeViewState("group=none&sort=longest")).toEqual(state({ group: "none", sort: "longest" }));
  });

  it("reads every field", () => {
    const decoded = decodeViewState(
      "genre=Kids&length=5-20&format=Vlog&channel=UC1&q=cats&watched=show&hidden=show&group=channel&sort=shortest&minutes=30",
    );
    expect(decoded).toEqual({
      genres: ["Kids"],
      lengths: ["5-20"],
      formats: ["Vlog"],
      channelIds: ["UC1"],
      search: "cats",
      showWatched: true,
      showHidden: true,
      group: "channel",
      sort: "shortest",
      minutes: 30,
    });
  });

  it("ignores unknown parameters", () => {
    expect(decodeViewState("foo=bar&utm_source=x&group=none")).toEqual(state({ group: "none" }));
  });

  it("drops genres, lengths and formats that are not in the lists", () => {
    expect(decodeViewState("genre=Nonsense&genre=Music+%26+Relaxation&length=huge&length=under-5&format=Opera&format=Vlog")).toEqual(
      state({ genres: ["Music & Relaxation"], lengths: ["under-5"], formats: ["Vlog"] }),
    );
  });

  it("falls back to the default for an invalid group or sort", () => {
    expect(decodeViewState("group=bogus&sort=sideways")).toEqual(DEFAULT_VIEW_STATE);
    expect(decodeViewState("group=&sort=")).toEqual(DEFAULT_VIEW_STATE);
  });

  it("keeps a repeated choice once, at its first position", () => {
    const decoded = decodeViewState("genre=Music+%26+Relaxation&genre=History&genre=Music+%26+Relaxation&channel=a&channel=b&channel=a&length=5-20&length=5-20");
    expect(decoded.genres).toEqual(["Music & Relaxation", "History"]);
    expect(decoded.channelIds).toEqual(["a", "b"]);
    expect(decoded.lengths).toEqual(["5-20"]);
  });

  it("uses the first value of a repeated single-value parameter", () => {
    expect(decodeViewState("group=none&group=format&sort=longest&sort=shortest&minutes=5&minutes=9&q=a&q=b")).toEqual(
      state({ group: "none", sort: "longest", minutes: 5, search: "a" }),
    );
  });

  it("drops an empty channel id", () => {
    expect(decodeViewState("channel=&channel=UC1").channelIds).toEqual(["UC1"]);
  });

  it("accepts minutes only as a whole number above zero", () => {
    expect(decodeViewState("minutes=1").minutes).toBe(1);
    expect(decodeViewState("minutes=120").minutes).toBe(120);
    for (const bad of ["0", "-5", "1.5", "abc", "", "1e3", "+5", " 5", "5 ", "Infinity", "NaN", "0x10", "99999999999999999999"]) {
      expect(decodeViewState(`minutes=${encodeURIComponent(bad)}`).minutes).toBeNull();
    }
  });

  it("only treats watched=show and hidden=show as showing those videos", () => {
    expect(decodeViewState("watched=show").showWatched).toBe(true);
    expect(decodeViewState("hidden=show").showHidden).toBe(true);
    expect(decodeViewState("watched=show").showHidden).toBe(false);
    expect(decodeViewState("watched=1").showWatched).toBe(false);
    expect(decodeViewState("hidden").showHidden).toBe(false);
  });

  it("reads an old watched=hide link as the default", () => {
    expect(decodeViewState("watched=hide")).toEqual(DEFAULT_VIEW_STATE);
  });

  it("returns arrays that are not shared with the default state", () => {
    const a = decodeViewState("");
    expect(a.genres).not.toBe(DEFAULT_VIEW_STATE.genres);
    expect(a.lengths).not.toBe(DEFAULT_VIEW_STATE.lengths);
    expect(a.formats).not.toBe(DEFAULT_VIEW_STATE.formats);
    expect(a.channelIds).not.toBe(DEFAULT_VIEW_STATE.channelIds);
    a.genres.push("Music & Relaxation");
    expect(DEFAULT_VIEW_STATE.genres).toEqual([]);
    expect(decodeViewState("").genres).toEqual([]);
  });

  it("never throws on garbage", () => {
    const garbage = [
      "%",
      "%zz",
      "%E0%A4%A",
      "&&&&",
      "====",
      "=&=",
      "?????",
      "genre",
      "genre=%00",
      "q=%ff%fe",
      "\ud800",
      "q=\ud800",
      "<script>alert(1)</script>",
      "__proto__=x&constructor=y&toString=z",
      "genre[]=Kids",
      "a".repeat(100_000),
      "\n\t ",
    ];
    for (const query of garbage) expect(() => decodeViewState(query)).not.toThrow();
    expect(decodeViewState("__proto__=x&constructor=y")).toEqual(DEFAULT_VIEW_STATE);
    expect(() => decodeViewState(undefined as unknown as string)).not.toThrow();
    expect(() => decodeViewState(null as unknown as string)).not.toThrow();
  });
});

describe("isValidMinutes", () => {
  it("S5: accepts whole numbers above zero that are safe integers", () => {
    for (const ok of [1, 45, 120, Number.MAX_SAFE_INTEGER]) expect(isValidMinutes(ok), String(ok)).toBe(true);
  });

  it("S5: rejects zero, negatives, fractions, non-numbers and numbers too big to survive the address bar", () => {
    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number("99999999999999999999"), 2 ** 53]) {
      expect(isValidMinutes(bad), String(bad)).toBe(false);
    }
  });

  it("S5: every accepted value survives encode then decode", () => {
    for (const minutes of [1, 45, Number.MAX_SAFE_INTEGER]) {
      expect(decodeViewState(encodeViewState(state({ minutes }))).minutes).toBe(minutes);
    }
  });
});

describe("round trip", () => {
  const states: ViewState[] = [
    DEFAULT_VIEW_STATE,
    state({ genres: ["Music & Relaxation", "History", "Math & Data"] }),
    state({ lengths: ["over-60", "under-5", "20-60", "5-20"] }),
    state({ formats: ["Podcast & Interview", "Lecture & Talk"] }),
    state({ channelIds: ["UCabc_-123", "UC with space", "UC&x=y"] }),
    state({ search: "hello world" }),
    state({ search: "a & b = c ? d # e + f % g" }),
    state({ search: "  leading and trailing  " }),
    state({ search: "   " }),
    state({ search: "日本語 café naïve ünïcödé" }),
    state({ search: "emoji 🎬 and 🎵" }),
    state({ search: "quote \" ' and \\ slash / and ?query=1&x" }),
    state({ showWatched: true }),
    state({ showHidden: true }),
    state({ showWatched: true, showHidden: true }),
    state({ group: "none" }),
    state({ group: "channel", sort: "uploaded-oldest" }),
    state({ minutes: 1 }),
    state({ minutes: 90 }),
    state({
      genres: ["Kids", "Comedy"],
      lengths: ["5-20"],
      formats: ["Review"],
      channelIds: ["UC1", "UC2"],
      search: "multi word search & more",
      showWatched: true,
      showHidden: true,
      group: "format",
      sort: "longest",
      minutes: 25,
    }),
    ...GROUP_KEYS.map((group) => state({ group })),
    ...SORT_KEYS.map((sort) => state({ sort })),
    ...GENRES.map((genre) => state({ genres: [genre] })),
    ...FORMATS.map((format) => state({ formats: [format] })),
    ...LENGTH_BUCKETS.map((length) => state({ lengths: [length] })),
  ];

  it("returns an equal state for every valid state", () => {
    for (const s of states) expect(decodeViewState(encodeViewState(s))).toEqual(s);
  });

  it("also works with a leading question mark", () => {
    for (const s of states) expect(decodeViewState(`?${encodeViewState(s)}`)).toEqual(s);
  });

  it("encodes the same state to the same string again", () => {
    for (const s of states) {
      const query = encodeViewState(s);
      expect(encodeViewState(decodeViewState(query))).toBe(query);
    }
  });
});
