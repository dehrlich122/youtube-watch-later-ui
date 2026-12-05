import { HANDOFF_MESSAGES, YOUTUBE_ORIGIN } from "shared";
import { describe, expect, it } from "vitest";
import { libraryOf, payloadOf, storedVideo } from "./importTestBuilders";
import { describeImport, readBookmarkletMessage, receivedMessage, shownVideoCount } from "./receiveImport";

const FIRST = payloadOf([{ id: "aaaaaaaaaaa" }, { id: "bbbbbbbbbbb" }, { id: "ccccccccccc", unavailable: true }]);

describe("receivedMessage", () => {
  it("accepts with no reasons, and refuses with the reasons", () => {
    expect(receivedMessage({ ok: true })).toEqual({ type: HANDOFF_MESSAGES.received, accepted: true, reasons: [] });
    expect(receivedMessage({ ok: false, reasons: ["payload: not an object"] })).toEqual({
      type: HANDOFF_MESSAGES.received,
      accepted: false,
      reasons: ["payload: not an object"],
    });
  });
});

describe("readBookmarkletMessage", () => {
  const progress = { type: HANDOFF_MESSAGES.progress, loaded: 3, total: 10 };

  it("reads the three message types from YouTube", () => {
    expect(readBookmarkletMessage(YOUTUBE_ORIGIN, progress)).toEqual(progress);
    expect(readBookmarkletMessage(YOUTUBE_ORIGIN, { type: HANDOFF_MESSAGES.progress, loaded: 3 })).toEqual({
      type: HANDOFF_MESSAGES.progress,
      loaded: 3,
    });
    expect(readBookmarkletMessage(YOUTUBE_ORIGIN, { type: HANDOFF_MESSAGES.error, message: "Oops" })).toEqual({
      type: HANDOFF_MESSAGES.error,
      message: "Oops",
    });
    expect(readBookmarkletMessage(YOUTUBE_ORIGIN, { type: HANDOFF_MESSAGES.list, payload: FIRST })?.type).toBe(HANDOFF_MESSAGES.list);
  });

  it("ignores any other origin and any other shape", () => {
    expect(readBookmarkletMessage("https://evil.example", progress)).toBeNull();
    expect(readBookmarkletMessage("https://youtube.com", progress)).toBeNull();
    for (const data of [null, "wlo:list", 5, {}, { type: "other" }, { type: HANDOFF_MESSAGES.progress }, { type: HANDOFF_MESSAGES.list }, { type: HANDOFF_MESSAGES.error, message: 3 }]) {
      expect(readBookmarkletMessage(YOUTUBE_ORIGIN, data)).toBeNull();
    }
  });
});

describe("shownVideoCount", () => {
  it("Rb7: counts the videos the list shows, not the ones flagged private or deleted", () => {
    const library = libraryOf([storedVideo("aaaaaaaaaaa"), storedVideo("bbbbbbbbbbb", { unavailable: true }), storedVideo("ccccccccccc")]);
    expect(shownVideoCount(library)).toBe("2 videos");
    expect(shownVideoCount(libraryOf([storedVideo("aaaaaaaaaaa")]))).toBe("1 video");
  });
});

describe("describeImport", () => {
  const base = { found: 1204, added: 0, removed: 0, updated: 0, unavailable: 0 };

  it("does not say 0 removed on a first import", () => {
    expect(describeImport({ ...base, added: 1204 }, true)).toEqual(["Read 1,204 videos on Watch Later. Your list is ready."]);
  });

  it("Rb6: says how many rows were read, not how long the list is, and then the rows that are not shown", () => {
    expect(describeImport({ ...base, found: 131, added: 131, unavailable: 2 }, true)).toEqual([
      "Read 131 videos on Watch Later. Your list is ready.",
      "2 videos are private or deleted, so they are not shown.",
    ]);
    expect(describeImport({ ...base, found: 131, unavailable: 1 }, false)[0]).toBe("Read 131 videos on Watch Later.");
    expect(describeImport({ ...base, found: 1 }, false)[0]).toBe("Read 1 video on Watch Later.");
  });

  it("names only what changed, in plain sentences", () => {
    const lines = describeImport({ ...base, added: 1, removed: 3, updated: 2, unavailable: 1 }, false);
    expect(lines).toEqual([
      "Read 1,204 videos on Watch Later.",
      "1 video added since your last import.",
      "3 videos no longer on Watch Later, so they were taken off your list.",
      "2 videos had a title, channel or length that changed.",
      "1 video is private or deleted, so it is not shown.",
    ]);
  });

  it("says when nothing changed", () => {
    expect(describeImport(base, false)).toEqual(["Read 1,204 videos on Watch Later.", "Nothing has changed since your last import."]);
  });
});
