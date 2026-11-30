import { HANDOFF_MESSAGES, YOUTUBE_ORIGIN } from "shared";
import { describe, expect, it } from "vitest";
import { clearImportLog, IMPORT_LOG_STORAGE_KEY, loadImportLog } from "./importLog";
import { libraryOf, payloadOf, refusingStore, storedVideo, T0, T1, T2 } from "./importTestBuilders";
import { describeImport, readBookmarkletMessage, receiveImport, receivedMessage, receivePastedText, shownVideoCount } from "./receiveImport";
import { loadLibrary, memoryStore, saveLibrary } from "./storage";

const FIRST = payloadOf([{ id: "aaaaaaaaaaa" }, { id: "bbbbbbbbbbb" }, { id: "ccccccccccc", unavailable: true }]);

function storedIds(store: ReturnType<typeof memoryStore>): string[] {
  const loaded = loadLibrary(store);
  return loaded.status === "ok" ? loaded.value.videos.map((video) => video.id) : [];
}

function logKinds(store: ReturnType<typeof memoryStore>): string[] {
  const loaded = loadImportLog(store);
  return loaded.status === "ok" ? loaded.value.entries.map((entry) => entry.kind) : [];
}

describe("receiveImport", () => {
  it("keeps a first import: the list, a full log entry, and a summary", () => {
    const store = memoryStore();
    const outcome = receiveImport(FIRST, "tab", store, T0);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.first).toBe(true);
    expect(outcome.logSaved).toBe(true);
    expect(outcome.summary).toMatchObject({ found: 3, added: 3, removed: 0, unavailable: 1 });
    expect(storedIds(store)).toEqual(["aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc"]);
    expect(logKinds(store)).toEqual(["full"]);
  });

  it("merges a second import: one removed, one added, logged as changes", () => {
    const store = memoryStore();
    receiveImport(FIRST, "tab", store, T0);
    const second = payloadOf([{ id: "aaaaaaaaaaa" }, { id: "ddddddddddd" }, { id: "ccccccccccc", unavailable: true }]);
    const outcome = receiveImport(second, "paste", store, T1);
    expect(outcome.ok && outcome.first).toBe(false);
    expect(outcome.ok && outcome.summary).toMatchObject({ added: 1, removed: 1 });
    expect(storedIds(store)).toEqual(["aaaaaaaaaaa", "ddddddddddd", "ccccccccccc"]);
    expect(logKinds(store)).toEqual(["full", "changes"]);
    const log = loadImportLog(store);
    expect(log.status === "ok" && log.value.entries[1]?.via).toBe("paste");
  });

  it("refuses a list the checker refuses, with every reason, and stores nothing", () => {
    const store = memoryStore();
    const outcome = receiveImport({ version: 1, videos: "no" }, "tab", store, T0);
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.kind).toBe("invalid");
    expect(outcome.reasons.length).toBeGreaterThan(1);
    expect(loadLibrary(store).status).toBe("empty");
    expect(store.getItem(IMPORT_LOG_STORAGE_KEY)).toBeNull();
  });

  it("leaves the stored list alone when a later list is refused", () => {
    const store = memoryStore();
    saveLibrary(store, libraryOf([storedVideo("aaaaaaaaaaa")]));
    expect(receiveImport(42, "tab", store, T1).ok).toBe(false);
    expect(storedIds(store)).toEqual(["aaaaaaaaaaa"]);
  });

  it("says text that is not JSON is not a list, and stores nothing", () => {
    const store = memoryStore();
    const outcome = receivePastedText("hello there", store, T0);
    expect(outcome).toMatchObject({ ok: false, kind: "not-json" });
    expect(loadLibrary(store).status).toBe("empty");
  });

  it("takes pasted JSON through the same checks, as via paste", () => {
    const store = memoryStore();
    expect(receivePastedText(JSON.stringify(FIRST), store, T0).ok).toBe(true);
    expect(storedIds(store)).toHaveLength(3);
    expect(receivePastedText(JSON.stringify({ nope: true }), store, T1)).toMatchObject({ ok: false, kind: "invalid" });
  });

  it("says nothing happened when the library cannot be saved", () => {
    const outcome = receiveImport(FIRST, "tab", refusingStore, T0);
    expect(outcome).toMatchObject({ ok: false, kind: "not-saved" });
  });

  it("keeps the list and reports the log as unsaved when only the log cannot be saved", () => {
    const base = memoryStore();
    const store = {
      ...base,
      setItem: (key: string, value: string) => {
        if (key === IMPORT_LOG_STORAGE_KEY) throw new Error("quota is full");
        base.setItem(key, value);
      },
    };
    const outcome = receiveImport(FIRST, "tab", store, T0);
    expect(outcome.ok && outcome.logSaved).toBe(false);
    expect(storedIds(base)).toHaveLength(3);
    expect(base.getItem(IMPORT_LOG_STORAGE_KEY)).toBeNull();
  });
});

describe("Rb1: an unreadable stored log", () => {
  const unreadable = ["{not json", JSON.stringify({ version: 99, entries: [] }), JSON.stringify({ version: 1, entries: "no" })];

  it.each(unreadable)("is left byte for byte as it was, and the import is reported as not logged (%s)", (text) => {
    const store = memoryStore();
    store.setItem(IMPORT_LOG_STORAGE_KEY, text);
    const outcome = receiveImport(FIRST, "tab", store, T0);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.logSaved).toBe(false);
    expect(outcome.logUnreadable).toBe(true);
    expect(storedIds(store)).toHaveLength(3);
    expect(store.getItem(IMPORT_LOG_STORAGE_KEY)).toBe(text);
  });

  it("is not touched by a second import either, and a cleared log starts again with a full entry", () => {
    const store = memoryStore();
    receiveImport(FIRST, "tab", store, T0);
    store.setItem(IMPORT_LOG_STORAGE_KEY, "{not json");
    receiveImport(payloadOf([{ id: "aaaaaaaaaaa" }]), "tab", store, T1);
    expect(store.getItem(IMPORT_LOG_STORAGE_KEY)).toBe("{not json");
    clearImportLog(store);
    const outcome = receiveImport(payloadOf([{ id: "aaaaaaaaaaa" }, { id: "ddddddddddd" }]), "tab", store, T2);
    expect(outcome.ok && outcome.logSaved).toBe(true);
    expect(outcome.ok && outcome.logUnreadable).toBe(false);
    expect(logKinds(store)).toEqual(["full"]);
  });

  it("is told apart from a log that was merely not saved", () => {
    const outcome = receiveImport(FIRST, "tab", memoryStore(), T0);
    expect(outcome.ok && outcome.logUnreadable).toBe(false);
  });
});

describe("receivedMessage", () => {
  it("accepts with no reasons, and refuses with the reasons", () => {
    const accepted = receiveImport(FIRST, "tab", memoryStore(), T0);
    expect(receivedMessage(accepted)).toEqual({ type: HANDOFF_MESSAGES.received, accepted: true, reasons: [] });
    const refused = receiveImport(null, "tab", memoryStore(), T0);
    expect(receivedMessage(refused)).toEqual({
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
