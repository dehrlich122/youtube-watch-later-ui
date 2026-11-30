import { describe, expect, it } from "vitest";
import { loadFixture } from "./loadFixture";

const ROWS = "ytd-playlist-video-renderer";

interface RowData {
  videoId: string;
  lengthSeconds: string;
  isPlayable: boolean;
  title: { runs: { text: string }[] };
  index: { simpleText: string };
  lengthText: { simpleText: string };
  shortBylineText?: { runs: { text: string; navigationEndpoint: { browseEndpoint: { browseId: string } } }[] };
}

function rows(document: Document): (Element & { data: RowData })[] {
  return Array.from(document.querySelectorAll(ROWS)) as (Element & { data: RowData })[];
}

function row(document: Document, videoId: string) {
  const found = rows(document).find((r) => r.data.videoId === videoId);
  if (!found) throw new Error(`no row for ${videoId}`);
  return found;
}

describe("the Watch Later fixture", () => {
  it("has every row, in order, at the Watch Later address and no continuation element", () => {
    const document = loadFixture();
    expect(document.location.href).toBe("https://www.youtube.com/playlist?list=WL");
    expect(rows(document)).toHaveLength(12);
    expect(rows(document).map((r) => r.querySelector("#index")?.textContent)).toEqual(
      Array.from({ length: 12 }, (_, i) => String(i + 1)),
    );
    expect(document.querySelector("ytd-continuation-item-renderer")).toBeNull();
  });

  it("shows a header count above the row count, with the unavailable-videos alert", () => {
    const document = loadFixture();
    const items = document.querySelectorAll("ytd-playlist-header-renderer .byline-item");
    expect(items[0]?.textContent).toBe("15 videos");
    expect(document.querySelector("ytd-alert-with-button-renderer #text")?.textContent).toMatch(/unavailable/i);
  });

  it("covers the three clock shapes, with the clock text twice in the renderer", () => {
    const document = loadFixture();
    const clocks = rows(document).map((r) => r.querySelector(".ytBadgeShapeText")?.textContent);
    expect(clocks).toContain("4:05");
    expect(clocks).toContain("12:34");
    expect(clocks).toContain("1:02:03");
    const renderer = row(document, "fxtAAAAAA01").querySelector("ytd-thumbnail-overlay-time-status-renderer");
    expect(renderer?.textContent?.split("4:05")).toHaveLength(3);
    expect(renderer?.querySelector("#time-status")?.hasAttribute("hidden")).toBe(true);
    expect(renderer?.querySelector("badge-shape")?.getAttribute("aria-label")).toBe("4 minutes, 5 seconds");
  });

  it("gives the other overlays their own text", () => {
    const overlay = row(loadFixture(), "fxtAAAAAA01").querySelector("#overlays");
    expect(overlay?.querySelector("ytd-thumbnail-overlay-playback-status-renderer")?.textContent).toBe("Watched");
    expect(overlay?.querySelector("ytd-thumbnail-overlay-resume-playback-renderer")?.textContent).toBe("Resume playing");
    expect(overlay?.querySelector("ytd-thumbnail-overlay-now-playing-renderer")?.textContent).toBe("Now playing");
  });

  it("links a channel by handle on one row and by /channel/UC… on another", () => {
    const document = loadFixture();
    expect(row(document, "fxtAAAAAA01").querySelector("ytd-channel-name a")?.getAttribute("href")).toBe("/@alpha-demo");
    expect(row(document, "fxtAAAAAA04").querySelector("ytd-channel-name a")?.getAttribute("href")).toBe(
      "/channel/UCfixtureGammaPlace0000003",
    );
  });

  it("has a row with no channel: an empty text element and no link, and no shortBylineText", () => {
    const none = row(loadFixture(), "fxtAAAAAA05");
    const text = none.querySelector("ytd-channel-name #text");
    expect(text?.hasAttribute("is-empty")).toBe(true);
    expect(text?.getAttribute("title")).toBe("");
    expect(none.querySelector("ytd-channel-name a")).toBeNull();
    expect(none.data.shortBylineText).toBeUndefined();
  });

  it("keeps an ampersand, quotes and non-Latin characters in the title as plain text", () => {
    const document = loadFixture();
    const link = row(document, "fxtAAAAAA06").querySelector("a#video-title");
    expect(link?.textContent).toBe("Tom & Jerry's \"quiet\" Q&A <live> session");
    expect(link?.getAttribute("title")).toBe(link?.textContent);
    expect(row(document, "fxtAAAAAA07").data.title.runs[0]?.text).toContain("日本語");
  });

  it("puts YouTube's renderer object on each row's data property", () => {
    const first = row(loadFixture(), "fxtAAAAAA01");
    expect(first.data).toEqual({
      videoId: "fxtAAAAAA01",
      lengthSeconds: "245",
      isPlayable: true,
      title: { runs: [{ text: "Invented basics, part one" }] },
      index: { simpleText: "1" },
      lengthText: { simpleText: "4:05" },
      shortBylineText: {
        runs: [
          {
            text: "Alpha Demo Channel",
            navigationEndpoint: { browseEndpoint: { browseId: "UCfixtureAlphaDemo0000001" } },
          },
        ],
      },
    });
    const link = first.querySelector("a#video-title");
    expect(link?.getAttribute("href")).toContain(`v=${first.data.videoId}`);
  });

  it("with a page size starts short with the continuation element last, and pages on scroll until none are left", async () => {
    const document = loadFixture({ pageSize: 5 });
    const window = document.defaultView as Window & typeof globalThis;
    const contents = document.querySelector("ytd-playlist-video-list-renderer #contents");
    expect(rows(document)).toHaveLength(5);
    expect(contents?.lastElementChild?.localName).toBe("ytd-continuation-item-renderer");

    for (const expected of [10, 12]) {
      window.dispatchEvent(new window.Event("scroll"));
      await new Promise((resolve) => setTimeout(resolve, 450));
      expect(rows(document)).toHaveLength(expected);
    }
    expect(document.querySelector("ytd-continuation-item-renderer")).toBeNull();
    expect(rows(document).map((r) => r.data.index.simpleText)).toEqual(
      Array.from({ length: 12 }, (_, i) => String(i + 1)),
    );
  });
});
