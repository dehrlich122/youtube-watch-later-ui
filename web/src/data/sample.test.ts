import { type ClassifiedVideo, ENERGY_LEVELS, FORMATS, GENRES } from "shared";
import { describe, expect, it } from "vitest";
import { sampleLibrary } from "./sample";

// Every sample video is fully classified; the tests below check each field at run time.
const videos = sampleLibrary.videos as ClassifiedVideo[];
const isIsoTimestamp = (value: string) => !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;
const countBy = (key: (v: (typeof videos)[number]) => string) => {
  const counts = new Map<string, number>();
  for (const v of videos) counts.set(key(v), (counts.get(key(v)) ?? 0) + 1);
  return counts;
};

describe("sample library: every record is valid", () => {
  it("has unique ids", () => {
    expect(new Set(videos.map((v) => v.id)).size).toBe(videos.length);
  });

  it.each(videos)("$id has known values, a positive length and valid dates", (v) => {
    expect(GENRES).toContain(v.genre);
    expect(FORMATS).toContain(v.format);
    expect(ENERGY_LEVELS).toContain(v.energy);
    expect(Number.isInteger(v.lengthSeconds) && v.lengthSeconds > 0).toBe(true);
    expect(Number.isInteger(v.viewCount) && v.viewCount >= 0).toBe(true);
    expect(v.title.trim()).not.toBe("");
    expect(v.summary.trim()).not.toBe("");
    expect(isIsoTimestamp(v.uploadedAt)).toBe(true);
    expect(isIsoTimestamp(v.firstSeenAt)).toBe(true);
    expect(v.firstSeenAt >= v.uploadedAt).toBe(true);
    expect(v.firstSeenAt >= "2023-11-29" && v.firstSeenAt < sampleLibrary.updatedAt).toBe(true);
  });

  it("gives each channel id exactly one name", () => {
    const names = new Map<string, Set<string>>();
    for (const v of videos) names.set(v.channelId, (names.get(v.channelId) ?? new Set()).add(v.channelName));
    for (const set of names.values()) expect(set.size).toBe(1);
  });
});

describe("sample library: reads like a real backlog", () => {
  it("has about 120 videos", () => {
    expect(videos.length).toBeGreaterThanOrEqual(110);
    expect(videos.length).toBeLessThanOrEqual(130);
  });

  it("has every genre, with uneven counts", () => {
    const counts = countBy((v) => v.genre);
    expect([...counts.keys()].sort()).toEqual([...GENRES].sort());
    expect(Math.max(...counts.values())).toBeGreaterThanOrEqual(3 * Math.min(...counts.values()));
  });

  it("has lengths from under a minute to over three hours", () => {
    const lengths = videos.map((v) => v.lengthSeconds);
    expect(Math.min(...lengths)).toBeLessThan(60);
    expect(Math.max(...lengths)).toBeGreaterThan(3 * 3600);
  });

  it("has uploads from 2012 to 2026 and first-seen dates across all three years", () => {
    const uploadYears = new Set(videos.map((v) => v.uploadedAt.slice(0, 4)));
    expect(uploadYears).toContain("2012");
    expect(uploadYears).toContain("2026");
    const seenYears = new Set(videos.map((v) => v.firstSeenAt.slice(0, 4)));
    expect([...seenYears].sort()).toEqual(["2023", "2024", "2025", "2026"]);
  });

  it("has around 60 channels, some of them repeated many times", () => {
    const counts = countBy((v) => v.channelId);
    expect(counts.size).toBeGreaterThanOrEqual(50);
    expect(counts.size).toBeLessThanOrEqual(70);
    expect([...counts.values()].filter((n) => n >= 5).length).toBeGreaterThanOrEqual(3);
  });

  it("has a few videos already watched and none hidden", () => {
    const watched = videos.filter((v) => v.watched).length;
    expect(watched).toBeGreaterThanOrEqual(2);
    expect(watched).toBeLessThanOrEqual(10);
    expect(videos.some((v) => v.hidden)).toBe(false);
  });
});
