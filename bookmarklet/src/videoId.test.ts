// The id pattern lives once, in shared/src/export.ts; the validator and the page reader must agree on every id.
import { type ExportPayload, validateExportPayload, VIDEO_ID_PATTERN } from "shared";
import { describe, expect, it } from "vitest";
import { loadFixture } from "../fixtures/loadFixture";
import { readList } from "./readPage";

// [id, accepted]
const IDS: [string, boolean][] = [
  ["fxtAAAAAA01", true],
  ["-_-_-_-_-_-", true],
  ["abcdefghij", false],
  ["abcdefghijkl", false],
  ["abcdefghi j", false],
  ["abcdefghi.j", false],
  ["abcdefghi+j", false],
  ["ééééééééééé", false],
  ["abcdefghij\n", false],
  ["", false],
];

function validatorAccepts(id: string): boolean {
  const payload: ExportPayload = {
    version: 1,
    exportedAt: "2026-01-01T00:00:00.000Z",
    bookmarkletVersion: "test",
    pagePath: "/playlist?list=WL",
    scrapeMs: 1,
    hiddenUnavailableCount: 0,
    videos: [{ id, title: "t", position: 1, unavailable: false }],
  };
  return validateExportPayload(payload).ok;
}

function readerAccepts(id: string): boolean {
  const document = loadFixture();
  for (const row of Array.from(document.querySelectorAll("ytd-playlist-video-renderer")).slice(1)) row.remove();
  const row = document.querySelector("ytd-playlist-video-renderer") as Element & { data?: unknown };
  // The row's own data decides: the link no longer names a usable id.
  row.querySelector("a#video-title")?.setAttribute("href", "/watch?v=bad");
  row.data = { videoId: id };
  return readList(document).videos.length === 1;
}

describe("Ra7: one video id pattern", () => {
  it.each(IDS)("the pattern, the validator and the page reader agree on %j", (id, accepted) => {
    expect(VIDEO_ID_PATTERN.test(id)).toBe(accepted);
    expect(validatorAccepts(id)).toBe(accepted);
    expect(readerAccepts(id)).toBe(accepted);
  });
});
