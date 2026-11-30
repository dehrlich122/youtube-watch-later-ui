import { describe, expect, it } from "vitest";
import { EXPORT_PAYLOAD_VERSION, type ExportPayload, HANDOFF_MESSAGES, validateExportPayload } from "./export";

// Invented data only.
const payload = (): ExportPayload => ({
  version: EXPORT_PAYLOAD_VERSION,
  exportedAt: "2026-11-30T10:00:00.000Z",
  bookmarkletVersion: "1",
  pagePath: "/playlist?list=WL",
  scrapeMs: 4200,
  headerCount: 4,
  hiddenUnavailableCount: 1,
  videos: [
    { id: "aaaaaaaaaa1", title: "Tea & \"Toast\"", channelName: "Kettle Club", channelId: "UCaaaaaaaaaaaaaaaaaaaaaa", lengthSeconds: 61, position: 1, unavailable: false },
    { id: "bbbbbbbbb-2", title: "雨の音", position: 2, unavailable: false },
    { id: "ccccccccc_3", title: "[Private video]", position: 3, unavailable: true },
  ],
});

describe("validateExportPayload", () => {
  it("accepts a valid payload, with channel and length absent on some rows", () => {
    expect(validateExportPayload(payload())).toEqual({ ok: true, payload: payload() });
  });

  it("survives a JSON round trip, as the paste box receives it", () => {
    expect(validateExportPayload(JSON.parse(JSON.stringify(payload())))).toEqual({ ok: true, payload: payload() });
  });

  it("accepts a payload with no header count", () => {
    const { headerCount: _, ...rest } = payload();
    expect(validateExportPayload(rest)).toEqual({ ok: true, payload: rest });
  });

  it("drops unknown extra properties", () => {
    const extra = { ...payload(), future: 1, videos: payload().videos.map((v) => ({ ...v, likes: 3 })) };
    expect(validateExportPayload(extra)).toEqual({ ok: true, payload: payload() });
  });

  it("refuses what is not an object", () => {
    for (const value of [null, undefined, "text", 3, []]) {
      expect(validateExportPayload(value)).toEqual({ ok: false, reasons: ["payload: not an object"] });
    }
  });

  it("names every problem it finds", () => {
    const bad = {
      ...payload(),
      version: 2,
      exportedAt: "yesterday",
      pagePath: "playlist",
      scrapeMs: -1,
      videos: [
        { id: "short", title: 5, position: 0, unavailable: "no", lengthSeconds: 0, channelName: 1 },
        { ...payload().videos[0], position: 2 },
        { ...payload().videos[0], position: 3 },
      ],
    };
    const result = validateExportPayload(bad);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reasons).toEqual([
      "version: expected 1",
      "exportedAt: not an ISO timestamp",
      "pagePath: not a path",
      "scrapeMs: not a whole number",
      "videos[0].id: not an 11-character video id",
      "videos[0].title: not a string",
      "videos[0].channelName: not a string",
      "videos[0].lengthSeconds: not a whole number above 0",
      "videos[0].position: not a whole number from 1",
      "videos[0].unavailable: not true or false",
      "videos[2].id: appears twice",
    ]);
  });

  describe("positions", () => {
    const withPositions = (positions: number[]) => ({
      ...payload(),
      videos: positions.map((position, i) => ({
        id: `ddddddddd${String(i).padStart(2, "0")}`,
        title: `Video ${i}`,
        position,
        unavailable: false,
      })),
    });

    it("accepts positions that run 1, 2, 3 in list order, and an empty list", () => {
      expect(validateExportPayload(withPositions([1, 2, 3])).ok).toBe(true);
      expect(validateExportPayload(withPositions([])).ok).toBe(true);
    });

    it.each([
      ["repeated", [1, 1], "videos[1].position: expected 2"],
      ["repeated further on", [1, 2, 2], "videos[2].position: expected 3"],
      ["out of order", [3, 1, 2], "videos[0].position: expected 1"],
      ["skipped", [1, 3], "videos[1].position: expected 2"],
      ["not starting at 1", [2, 3], "videos[0].position: expected 1"],
    ])("refuses positions that are %s, naming the first video that is off", (_name, positions, first) => {
      const result = validateExportPayload(withPositions(positions));
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.reasons[0]).toBe(first);
    });

    it("gives one reason per video, and keeps the 'not a whole number' reason for a position that is no number", () => {
      const result = validateExportPayload(withPositions([2, 1, 0]));
      expect(result).toEqual({
        ok: false,
        reasons: [
          "videos[0].position: expected 1",
          "videos[1].position: expected 2",
          "videos[2].position: not a whole number from 1",
        ],
      });
    });
  });
});

describe("HANDOFF_MESSAGES", () => {
  it("gives every message a distinct, prefixed type", () => {
    const types = Object.values(HANDOFF_MESSAGES);
    expect(new Set(types).size).toBe(types.length);
    for (const type of types) expect(type).toMatch(/^wlo:/);
  });
});
