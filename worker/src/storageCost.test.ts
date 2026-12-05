// The measurement that fixed the storage layout (M3-0b; the figures are quoted in store.ts). It times, on a
// 5,000-video list with every enrichment field filled, the CPU work each route would do on the Worker: parsing and
// serialising the stored list, validating and merging an import, appending its log entry, and parsing the
// YouTube details. Run it alone to read the figures:
//   npx vitest run worker/src/storageCost.test.ts
// It asserts sizes, never times (a shared CI machine's timings say nothing); the times are printed.
import {
  appendImportLogEntry,
  emptyImportLog,
  type ExportPayload,
  type Library,
  mergeImport,
  validateExportPayload,
  type Video,
  type YouTubeDetails,
} from "shared";
import { describe, expect, it } from "vitest";

const COUNT = 5000;
const NOW = "2026-12-05T12:00:00.000Z";

function idOf(i: number): string {
  return `v${String(i).padStart(10, "0")}`;
}

function enrichedVideo(i: number): Video {
  return {
    id: idOf(i),
    title: `An ordinary video title of a typical length, number ${i}`,
    channelName: `Channel number ${i % 400}`,
    channelId: `UC${String(i % 400).padStart(22, "x")}`,
    lengthSeconds: 60 + ((i * 37) % 5400),
    uploadedAt: new Date(Date.UTC(2015, 0, 1) + i * 86_400_000).toISOString(),
    firstSeenAt: "2026-11-01T10:00:00.000Z",
    viewCount: i * 1013,
    enrichment: "found",
    position: i + 1,
    watched: i % 9 === 0,
    hidden: i % 31 === 0,
  };
}

function libraryOf(count: number): Library {
  const videos = Array.from({ length: count }, (_, i) => enrichedVideo(i));
  return {
    videos,
    updatedAt: NOW,
    lastImportedAt: "2026-11-01T10:00:00.000Z",
    archive: Array.from({ length: 500 }, (_, i) => enrichedVideo(count + i)),
  };
}

/** The next import: the same list with 20 removed, 20 added at the top and the rest moved down. */
function nextPayload(count: number): ExportPayload {
  const ids = [...Array.from({ length: 20 }, (_, i) => count + 1000 + i), ...Array.from({ length: count - 20 }, (_, i) => i)];
  return {
    version: 1,
    exportedAt: NOW,
    bookmarkletVersion: "1",
    pagePath: "/playlist?list=WL",
    scrapeMs: 60_000,
    hiddenUnavailableCount: 0,
    videos: ids.map((n, i) => {
      const v = enrichedVideo(n);
      return {
        id: v.id,
        title: v.title,
        channelName: v.channelName,
        channelId: v.channelId,
        lengthSeconds: v.lengthSeconds,
        position: i + 1,
        unavailable: false,
      };
    }),
  };
}

function detailsOf(count: number): Record<string, YouTubeDetails> {
  const description = "A description line of a typical YouTube video, with links and credits. ".repeat(14);
  const out: Record<string, YouTubeDetails> = {};
  for (let i = 0; i < count; i++) {
    out[idOf(i)] = {
      uploadedAt: enrichedVideo(i).uploadedAt as string,
      lengthSeconds: 600,
      categoryId: "27",
      tags: ["science", "explainer", "physics", "education", "long form"],
      description,
      viewCount: i * 1013,
      language: "en",
      topicCategories: ["https://en.wikipedia.org/wiki/Knowledge"],
    };
  }
  return out;
}

/** The median of `runs` timings of `work`, in milliseconds, after two warm-up runs. */
function medianMs(work: () => void, runs = 9): number {
  work();
  work();
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const start = performance.now();
    work();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  return Math.round(times[Math.floor(runs / 2)] * 100) / 100;
}

describe("the CPU cost of the stored list, 5,000 videos", () => {
  it("measures each step and prints the figures", () => {
    const library = libraryOf(COUNT);
    const { archive, ...shown } = library;
    const listText = JSON.stringify(shown);
    const archiveText = JSON.stringify(archive);
    const payload = nextPayload(COUNT);
    const body = JSON.stringify({ payload, via: "tab" });
    const detailsText = JSON.stringify(detailsOf(COUNT));
    const merged = mergeImport(library, payload, NOW);

    const figures = {
      listKiB: Math.round(listText.length / 1024),
      archiveKiB: Math.round(archiveText.length / 1024),
      detailsKiB: Math.round(detailsText.length / 1024),
      parseListMs: medianMs(() => JSON.parse(listText)),
      stringifyListMs: medianMs(() => JSON.stringify(shown)),
      parseBodyAndValidateMs: medianMs(() => validateExportPayload(JSON.parse(body).payload)),
      mergeImportMs: medianMs(() => mergeImport(library, payload, NOW)),
      appendLogMs: medianMs(() => appendImportLogEntry(emptyImportLog(), payload, merged, "tab")),
      parseDetailsMs: medianMs(() => JSON.parse(detailsText)),
    };
    console.info("storage cost, 5,000 videos:", JSON.stringify(figures));

    // The layout's premises: the list value is well under KV's 25 MiB, and the details are several times its size.
    expect(figures.listKiB).toBeLessThan(25 * 1024);
    expect(figures.detailsKiB).toBeGreaterThan(figures.listKiB);
    expect(merged.library.videos).toHaveLength(COUNT);
  });
});
