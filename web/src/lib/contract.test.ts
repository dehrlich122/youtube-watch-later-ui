// The M1-0 contract: every name the library logic (M1-1) and the UI (M1-2) build on exists, and the style tokens
// cover every genre. Behaviour tests live beside each module (library.test.ts, viewState.test.ts).
import { GENRES } from "shared";
import { describe, expect, it } from "vitest";
import tokensCss from "../styles/tokens.css?raw";
import * as library from "./library";
import { DEFAULT_VIEW_STATE, decodeViewState, encodeViewState } from "./viewState";

describe("library.ts", () => {
  it("declares every function", () => {
    for (const fn of [
      library.lengthBucket,
      library.filterVideos,
      library.sortVideos,
      library.groupVideos,
      library.totals,
      library.chipCounts,
      library.pickForMinutes,
    ]) {
      expect(typeof fn).toBe("function");
    }
  });

  it("labels every length bucket, sort key and grouping", () => {
    expect(Object.keys(library.LENGTH_BUCKET_LABELS)).toEqual([...library.LENGTH_BUCKETS]);
    expect(Object.keys(library.SORT_LABELS)).toEqual([...library.SORT_KEYS]);
    expect(Object.keys(library.GROUP_LABELS)).toEqual([...library.GROUP_KEYS]);
  });
});

describe("viewState.ts", () => {
  it("declares the encoder and the decoder", () => {
    expect(typeof encodeViewState).toBe("function");
    expect(typeof decodeViewState).toBe("function");
  });

  it("has a default for every field", () => {
    expect(Object.keys(DEFAULT_VIEW_STATE).sort()).toEqual(
      [
        "channelIds",
        "formats",
        "genres",
        "group",
        "hideWatched",
        "lengths",
        "minutes",
        "search",
        "sort",
      ].sort(),
    );
    expect(library.GROUP_KEYS).toContain(DEFAULT_VIEW_STATE.group);
    expect(library.SORT_KEYS).toContain(DEFAULT_VIEW_STATE.sort);
  });
});

describe("tokens.css", () => {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  // The first value of a variable is the light theme's, the last the dark theme's.
  const values = (name: string) => [...tokensCss.matchAll(new RegExp(`${name}:\\s*(#[0-9a-f]{6})`, "g"))].map((m) => m[1]);
  const slug = (genre: string) => genre.toLowerCase().replace(/[^a-z0-9]+/g, "-");

  it("gives every genre a colour that its label and both backgrounds can be read against", () => {
    const [onGenre] = values("--color-on-genre");
    const backgrounds = values("--color-bg");
    expect(backgrounds).toHaveLength(2);
    for (const genre of GENRES) {
      const [colour] = values(`--genre-${slug(genre)}`);
      expect(colour, genre).toBeDefined();
      expect(contrast(colour, onGenre), genre).toBeGreaterThanOrEqual(4.5);
      for (const bg of backgrounds) expect(contrast(colour, bg), `${genre} on ${bg}`).toBeGreaterThanOrEqual(3);
    }
  });
});
