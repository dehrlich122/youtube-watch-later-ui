import type { ExportedVideo } from "shared";
import { describe, expect, it } from "vitest";
import { loadFixture } from "../fixtures/loadFixture";
import { countRows, hasMoreToLoad, readHeaderCount, readList } from "./readPage";

const ALPHA = "UCfixtureAlphaDemo0000001";
const BETA = "UCfixtureBetaSample0000002";
const GAMMA = "UCfixtureGammaPlace0000003";
const DELTA = "UCfixtureDeltaIntl0000004";
const EPSILON = "UCfixtureEpsilonArch000005";

const ROW = "ytd-playlist-video-renderer";

function video(
  position: number,
  id: string,
  title: string,
  lengthSeconds: number,
  channel?: { name: string; id?: string },
): ExportedVideo {
  const v: ExportedVideo = { id, title, position, unavailable: false, lengthSeconds };
  if (channel) {
    v.channelName = channel.name;
    if (channel.id) v.channelId = channel.id;
  }
  return v;
}

const WITH_DATA: ExportedVideo[] = [
  video(1, "fxtAAAAAA01", "Invented basics, part one", 245, { name: "Alpha Demo Channel", id: ALPHA }),
  video(2, "fxtAAAAAA02", "A longer lesson with a made-up topic", 754, { name: "Beta Sample Studio", id: BETA }),
  video(3, "fxtAAAAAA03", "Feature-length invented documentary", 3723, { name: "Alpha Demo Channel", id: ALPHA }),
  video(4, "fxtAAAAAA04", "Linked by channel id, not by handle", 601, { name: "Gamma Placeholder", id: GAMMA }),
  video(5, "fxtAAAAAA05", "An item with no channel at all", 188),
  video(6, "fxtAAAAAA06", "Tom & Jerry's \"quiet\" Q&A <live> session", 1805, { name: "Beta Sample Studio", id: BETA }),
  video(7, "fxtAAAAAA07", "日本語のタイトル и русский заголовок — café ünïcode", 59, { name: "Канал Дельта 日本", id: DELTA }),
  video(8, "fxtAAAAAA08", "Right at the ten-minute mark", 600, { name: "Gamma Placeholder", id: GAMMA }),
  video(9, "fxtAAAAAA09", "Over ten hours, hour field has two digits", 36300, { name: "Epsilon Archive", id: EPSILON }),
  video(10, "fxtAAAAAA10", "Exactly one hour", 3600, { name: "Alpha Demo Channel", id: ALPHA }),
  video(11, "fxtAAAAAA11", "Id with an underscore and a dash", 3, { name: "Epsilon Archive", id: EPSILON }),
  video(12, "fxt_AAAA-12", "Last row of the invented list", 920, { name: "Beta Sample Studio", id: BETA }),
];

// Without `data`, only the /channel/UC… links give an id (rows 4 and 8); handles do not.
const WITHOUT_DATA: ExportedVideo[] = WITH_DATA.map((v) => {
  if (v.channelId && v.channelId !== GAMMA) {
    const { channelId: _dropped, ...rest } = v;
    return rest;
  }
  return v;
});

function rowsOf(document: Document): (Element & { data?: unknown })[] {
  return Array.from(document.querySelectorAll(ROW));
}

describe("readList", () => {
  it("reads all 12 fixture rows from the rows' data, with the header count", () => {
    const reading = readList(loadFixture());
    expect(reading.videos).toEqual(WITH_DATA);
    expect(reading.headerCount).toBe(15);
    expect(reading.rowCount).toBe(12);
    expect(reading.skipped).toBe(0);
  });

  it("keeps the ampersand, quotes, angle brackets and non-Latin text exactly", () => {
    const { videos } = readList(loadFixture());
    expect(videos[5]?.title).toBe("Tom & Jerry's \"quiet\" Q&A <live> session");
    expect(videos[6]?.channelName).toBe("Канал Дельта 日本");
  });

  it("leaves channelName and channelId out (absent properties) on the row with no channel", () => {
    const row5 = readList(loadFixture()).videos[4];
    expect(row5).toBeDefined();
    expect(Object.keys(row5 as object).sort()).toEqual(["id", "lengthSeconds", "position", "title", "unavailable"]);
  });

  it("with every row's data deleted returns the same list, with channel ids only where the markup has one", () => {
    const document = loadFixture();
    for (const row of rowsOf(document)) delete row.data;
    const reading = readList(document);
    expect(reading.videos).toEqual(WITHOUT_DATA);
    expect(reading.videos.filter((v) => v.channelId).map((v) => v.id)).toEqual(["fxtAAAAAA04", "fxtAAAAAA08"]);
    expect(reading.headerCount).toBe(15);
  });

  it("reads the length from the clock of the badge alone, not from the renderer's doubled text", () => {
    const document = loadFixture();
    for (const row of rowsOf(document)) delete row.data;
    expect(readList(document).videos.map((v) => v.lengthSeconds)).toEqual(WITH_DATA.map((v) => v.lengthSeconds));
  });

  it("leaves the length out when neither data nor the badge has one, and when the length is 0", () => {
    const document = loadFixture();
    const [first, second] = rowsOf(document);
    delete first?.data;
    first?.querySelector(".ytBadgeShapeText")?.replaceChildren("LIVE");
    (second?.data as { lengthSeconds: string }).lengthSeconds = "0";
    second?.querySelector(".ytBadgeShapeText")?.replaceChildren("");
    const { videos } = readList(document);
    expect(videos[0]).not.toHaveProperty("lengthSeconds");
    expect(videos[1]).not.toHaveProperty("lengthSeconds");
    expect(videos[2]?.lengthSeconds).toBe(3723);
  });

  it("marks a row unavailable only when data says isPlayable is false", () => {
    const document = loadFixture();
    (rowsOf(document)[2]?.data as { isPlayable: boolean }).isPlayable = false;
    const { videos } = readList(document);
    expect(videos.filter((v) => v.unavailable).map((v) => v.id)).toEqual(["fxtAAAAAA03"]);
  });

  it("takes the id from the title link when data has none", () => {
    const document = loadFixture();
    const row = rowsOf(document)[3];
    (row?.data as { videoId?: string }).videoId = undefined;
    expect(readList(document).videos[3]?.id).toBe("fxtAAAAAA04");
  });

  it("skips and counts a row with no readable id, and numbers the videos after it with no gap", () => {
    const document = loadFixture();
    const row = rowsOf(document)[4];
    delete row?.data;
    row?.querySelector("a#video-title")?.setAttribute("href", "/watch?list=WL");
    const reading = readList(document);
    expect(reading.rowCount).toBe(12);
    expect(reading.skipped).toBe(1);
    expect(reading.videos).toHaveLength(11);
    expect(reading.videos.map((v) => v.id)).not.toContain("fxtAAAAAA05");
    expect(reading.videos.map((v) => v.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(reading.videos[4]?.id).toBe("fxtAAAAAA06");
  });

  it("skips a row whose id was already read, so no id appears twice", () => {
    const document = loadFixture();
    (rowsOf(document)[1]?.data as { videoId: string }).videoId = "fxtAAAAAA01";
    const reading = readList(document);
    expect(reading.skipped).toBe(1);
    expect(new Set(reading.videos.map((v) => v.id)).size).toBe(reading.videos.length);
    expect(reading.videos.map((v) => v.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });

  it("returns an empty list, with no header count, on a page with no list", () => {
    const document = loadFixture();
    document.body.replaceChildren();
    expect(readList(document)).toEqual({ videos: [], rowCount: 0, skipped: 0 });
  });
});

describe("readHeaderCount", () => {
  it("reads the digits of the first span, in any digit grouping", () => {
    const document = loadFixture();
    const span = document.querySelector(
      "ytd-playlist-byline-renderer .metadata-stats yt-formatted-string.byline-item span",
    );
    expect(readHeaderCount(document)).toBe(15);
    span?.replaceChildren("1,204");
    expect(readHeaderCount(document)).toBe(1204);
    span?.replaceChildren("1.204");
    expect(readHeaderCount(document)).toBe(1204);
    span?.replaceChildren("no digits");
    expect(readHeaderCount(document)).toBeUndefined();
  });
});

describe("countRows and hasMoreToLoad", () => {
  it("count the rows and see the continuation element", () => {
    expect(countRows(loadFixture())).toBe(12);
    expect(hasMoreToLoad(loadFixture())).toBe(false);
    const paged = loadFixture({ pageSize: 5 });
    expect(countRows(paged)).toBe(5);
    expect(hasMoreToLoad(paged)).toBe(true);
  });
});
