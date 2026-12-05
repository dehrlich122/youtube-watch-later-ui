import { describe, expect, it } from "vitest";
import { ENERGY_LEVELS, FORMATS, GENRES, isAwaitingClassification, type Video } from "./video";

describe("the fixed lists", () => {
  it("has the twenty genres of the M1 spec, Other last", () => {
    expect(GENRES).toHaveLength(20);
    expect(GENRES.at(-1)).toBe("Other");
  });

  it("has no duplicates in any list", () => {
    for (const list of [GENRES, FORMATS, ENERGY_LEVELS]) {
      expect(new Set(list).size).toBe(list.length);
    }
  });

  it("has three energy levels, lightest first", () => {
    expect(ENERGY_LEVELS).toEqual(["Light", "Medium", "Deep"]);
  });
});

describe("isAwaitingClassification", () => {
  const bare = { id: "aaaaaaaaaa1", title: "Invented", firstSeenAt: "2026-12-05T10:00:00.000Z", watched: false, hidden: false } satisfies Video;

  it("waits only for a video YouTube found and nobody has labelled", () => {
    expect(isAwaitingClassification({ ...bare, enrichment: "found" })).toBe(true);
    expect(isAwaitingClassification(bare)).toBe(false);
    expect(isAwaitingClassification({ ...bare, enrichment: "not-found", unavailable: true })).toBe(false);
    expect(isAwaitingClassification({ ...bare, enrichment: "found", classification: "done" })).toBe(false);
    expect(isAwaitingClassification({ ...bare, enrichment: "found", classification: "failed" })).toBe(false);
  });

  it("does not wait while the video is unavailable, and waits again when it comes back", () => {
    const found = { ...bare, enrichment: "found" } satisfies Video;
    expect(isAwaitingClassification({ ...found, unavailable: true })).toBe(false);
    expect(isAwaitingClassification({ ...found, unavailable: false })).toBe(true);
    // An import rewrites `unavailable` from the page, and a video that is available again has none.
    const gone: Video = { ...found, unavailable: true };
    const cameBack: Video = { ...gone, unavailable: undefined };
    expect(isAwaitingClassification(gone)).toBe(false);
    expect(isAwaitingClassification(cameBack)).toBe(true);
    // A video labelled before it went away stays labelled either way.
    expect(isAwaitingClassification({ ...found, classification: "done", unavailable: false })).toBe(false);
  });
});
