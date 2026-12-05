// The M1-0 contract: every name the library logic (M1-1) and the UI (M1-2) build on exists, and the style tokens
// cover every genre. Behaviour tests live beside each module (library.test.ts, viewState.test.ts).
import { type ClassifiedVideo, GENRES, type Video, validateExportPayload, YOUTUBE_ORIGIN } from "shared";
import * as sharedModule from "shared";
import { describe, expect, it } from "vitest";
import { sampleLibrary } from "../data/sample";
import tokensCss from "../styles/tokens.css?raw";
import { genreColorVar } from "./genreColor";
import * as importLog from "./importLog";
import * as library from "./library";
import * as storage from "./storage";

describe("library.ts", () => {
  it("labels every length bucket, sort key and grouping", () => {
    expect(Object.keys(library.LENGTH_BUCKET_LABELS)).toEqual([...library.LENGTH_BUCKETS]);
    expect(Object.keys(library.SORT_LABELS)).toEqual([...library.SORT_KEYS]);
    expect(Object.keys(library.GROUP_LABELS)).toEqual([...library.GROUP_KEYS]);
  });
});

// The M2-0 contract: the stubs M2-2 and M2-3 implement exist, and a bare imported video is a legal `Video`.
describe("M2-0 contract", () => {
  it("declares every stub as a function", () => {
    for (const fn of [
      library.presentFields,
      sharedModule.mergeImport,
      storage.loadLibrary,
      storage.saveLibrary,
      storage.forgetLibrary,
      sharedModule.appendImportLogEntry,
      sharedModule.rebuildLoggedList,
      importLog.loadImportLog,
      importLog.saveImportLog,
      importLog.clearImportLog,
      sharedModule.serialiseImportLog,
    ]) {
      expect(typeof fn).toBe("function");
    }
    expect(sharedModule.IMPORTED_FIELDS).toContain("position");
    expect(sharedModule.emptyImportLog()).toEqual({ version: sharedModule.IMPORT_LOG_VERSION, entries: [] });
    expect(storage.LIBRARY_STORAGE_KEY).not.toBe(importLog.IMPORT_LOG_STORAGE_KEY);
    expect(storage.LIBRARY_SCHEMA_VERSION).toBe(1);
    expect(validateExportPayload).toBeTypeOf("function");
    expect(YOUTUBE_ORIGIN).toBe("https://www.youtube.com");
  });

  it("exports the types M2-2 and M2-4 build on", () => {
    const types: [
      sharedModule.ImportedField,
      sharedModule.VideoChange,
      sharedModule.LoggedField,
      sharedModule.LoggedChange,
      sharedModule.FullLogEntry,
      sharedModule.ChangesLogEntry,
      sharedModule.ImportLogEntry,
      storage.StoredLibrary,
    ] | null = null;
    expect(types).toBeNull();
  });

  it("keeps a store in memory", () => {
    const store = storage.memoryStore();
    store.setItem("k", "v");
    expect(store.getItem("k")).toBe("v");
    store.removeItem("k");
    expect(store.getItem("k")).toBeNull();
  });

  it("accepts a bare imported video and the sample as `Video`s, and stands in for a missing channel", () => {
    const bare = { id: "aaaaaaaaaa1", title: "Invented", firstSeenAt: "2026-11-30T10:00:00.000Z", watched: false, hidden: false } satisfies Video;
    const sample: ClassifiedVideo[] = sampleLibrary.videos as ClassifiedVideo[];
    const asVideos: Video[] = sample;
    expect(asVideos.length).toBeGreaterThan(100);
    expect(library.channelKey(bare)).toBe(library.MISSING_KEY);
    expect(library.channelKey({ ...bare, channelName: "Kettle Club" })).toBe("name:Kettle Club");
    expect(library.channelKey({ ...bare, channelName: "Kettle Club", channelId: "UCx" })).toBe("UCx");
    expect(library.filterVideos([bare, { ...bare, id: "bbbbbbbbbb2", unavailable: true }], { genres: [], lengths: [], formats: [], channelIds: [], search: "", hideWatched: false })).toEqual([bare]);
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

  it("gives every genre a colour that its label and both backgrounds can be read against", () => {
    const [onGenre] = values("--color-on-genre");
    const backgrounds = values("--color-bg");
    expect(backgrounds).toHaveLength(2);
    for (const genre of GENRES) {
      const [colour] = values(genreColorVar(genre));
      expect(colour, genre).toBeDefined();
      expect(contrast(colour, onGenre), genre).toBeGreaterThanOrEqual(4.5);
      for (const bg of backgrounds) expect(contrast(colour, bg), `${genre} on ${bg}`).toBeGreaterThanOrEqual(3);
    }
  });
});
