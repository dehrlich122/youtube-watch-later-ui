import { describe, expect, it } from "vitest";
import { ENERGY_LEVELS, FORMATS, GENRES, isAwaitingClassification, isClassifiedUnderCurrentList, LABELS_VERSION, type Video } from "./video";

describe("the fixed lists", () => {
  it("has the twenty-two genres of QA-006, in its order, Other last", () => {
    expect(GENRES).toHaveLength(22);
    expect(GENRES.slice(0, 3)).toEqual(["Productivity & Planning", "Psychology & Mental Health", "Philosophy"]);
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
    expect(isAwaitingClassification({ ...bare, enrichment: "found", classification: "done", labelsVersion: LABELS_VERSION })).toBe(false);
    expect(isAwaitingClassification({ ...bare, enrichment: "found", classification: "failed", labelsVersion: LABELS_VERSION })).toBe(false);
  });

  it("waits again for a video labelled against an older list (no labelsVersion means 1), done or failed (QA-006)", () => {
    const found = { ...bare, enrichment: "found" } satisfies Video;
    expect(LABELS_VERSION).toBe(2);
    for (const classification of ["done", "failed"] as const) {
      expect(isAwaitingClassification({ ...found, classification })).toBe(true);
      expect(isAwaitingClassification({ ...found, classification, labelsVersion: 1 })).toBe(true);
      expect(isAwaitingClassification({ ...found, classification, labelsVersion: LABELS_VERSION })).toBe(false);
      expect(isAwaitingClassification({ ...found, classification, labelsVersion: LABELS_VERSION + 1 })).toBe(false);
      // Neither unavailable nor unknown to YouTube waits, whatever the version.
      expect(isAwaitingClassification({ ...found, classification, unavailable: true })).toBe(false);
      expect(isAwaitingClassification({ ...bare, enrichment: "not-found", classification })).toBe(false);
    }
  });
});

describe("isClassifiedUnderCurrentList", () => {
  const bare = { id: "aaaaaaaaaa1", title: "Invented", firstSeenAt: "2026-12-05T10:00:00.000Z", watched: false, hidden: false, enrichment: "found" } satisfies Video;

  it("is true only for a classification given under the current version or a later one", () => {
    expect(isClassifiedUnderCurrentList(bare)).toBe(false);
    expect(isClassifiedUnderCurrentList({ ...bare, classification: "done" })).toBe(false);
    expect(isClassifiedUnderCurrentList({ ...bare, classification: "failed", labelsVersion: 1 })).toBe(false);
    expect(isClassifiedUnderCurrentList({ ...bare, classification: "done", labelsVersion: LABELS_VERSION })).toBe(true);
    expect(isClassifiedUnderCurrentList({ ...bare, classification: "failed", labelsVersion: LABELS_VERSION })).toBe(true);
    // A version without a classification is not a classification.
    expect(isClassifiedUnderCurrentList({ ...bare, labelsVersion: LABELS_VERSION })).toBe(false);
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
    expect(isAwaitingClassification({ ...found, classification: "done", labelsVersion: LABELS_VERSION, unavailable: false })).toBe(false);
  });
});
