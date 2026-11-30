import { validateExportPayload } from "shared";
import { describe, expect, it } from "vitest";
import { loadFixture } from "../fixtures/loadFixture";
import { buildPayload } from "./payload";
import { readList } from "./readPage";

const START = Date.UTC(2026, 10, 30, 9, 0, 0);

describe("buildPayload", () => {
  it("builds the fixture's payload exactly, and the validator accepts it", () => {
    const reading = readList(loadFixture());
    const payload = buildPayload({ reading, version: "1-e2e", startedAt: START, finishedAt: START + 4321.4 });
    expect(payload).toEqual({
      version: 1,
      exportedAt: "2026-11-30T09:00:04.321Z",
      bookmarkletVersion: "1-e2e",
      pagePath: "/playlist?list=WL",
      scrapeMs: 4321,
      headerCount: 15,
      hiddenUnavailableCount: 3,
      videos: reading.videos,
    });
    const check = validateExportPayload(JSON.parse(JSON.stringify(payload)));
    expect(check).toEqual({ ok: true, payload });
  });

  it("leaves headerCount out and counts no hidden videos when the header could not be read", () => {
    const document = loadFixture();
    document.querySelector("ytd-playlist-header-renderer")?.remove();
    const payload = buildPayload({ reading: readList(document), version: "1", startedAt: START, finishedAt: START });
    expect(payload).not.toHaveProperty("headerCount");
    expect(payload.hiddenUnavailableCount).toBe(0);
    expect(payload.scrapeMs).toBe(0);
    expect(validateExportPayload(payload).ok).toBe(true);
  });

  it("never lets the hidden count go below 0 when the rows outnumber the header", () => {
    const reading = { ...readList(loadFixture()), headerCount: 10 };
    expect(buildPayload({ reading, version: "1", startedAt: START, finishedAt: START }).hiddenUnavailableCount).toBe(0);
  });

  it("counts a skipped row as a row, since the header counts it too, and numbers the videos 1 to n", () => {
    const document = loadFixture();
    const row = document.querySelectorAll("ytd-playlist-video-renderer")[2];
    (row as { data?: unknown }).data = undefined;
    row?.querySelector("a#video-title")?.setAttribute("href", "/watch?list=WL");
    const payload = buildPayload({ reading: readList(document), version: "1", startedAt: START, finishedAt: START });
    expect(payload.videos).toHaveLength(11);
    expect(payload.videos.map((v, i) => v.position === i + 1)).not.toContain(false);
    expect(payload.hiddenUnavailableCount).toBe(3);
    expect(validateExportPayload(payload).ok).toBe(true);
  });
});
