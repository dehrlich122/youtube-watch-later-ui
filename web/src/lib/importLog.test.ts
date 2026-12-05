// The browser's storage of the import log. Building entries and rebuilding the list from them are tested beside the
// pure code in shared/src/importLog.test.ts.
import { appendImportLogEntry, emptyImportLog, IMPORT_LOG_VERSION, type ImportLog, mergeImport } from "shared";
import { describe, expect, it } from "vitest";
import { clearImportLog, IMPORT_LOG_STORAGE_KEY, loadImportLog, saveImportLog } from "./importLog";
import { payloadOf, refusingStore, T0, T1 } from "./importTestBuilders";
import { LIBRARY_STORAGE_KEY, memoryStore } from "./storage";

/** A log of two imports: a full entry, then a changes entry. */
function twoImports(): ImportLog {
  const [p0, p1] = [payloadOf([{ id: "a", channelName: "X" }, { id: "b" }]), payloadOf([{ id: "c" }, { id: "a" }])];
  const first = mergeImport(null, p0, T0);
  const log = appendImportLogEntry(emptyImportLog(), p0, first, "tab");
  return appendImportLogEntry(log, p1, mergeImport(first.library, p1, T1), "paste");
}

describe("loadImportLog, saveImportLog, clearImportLog", () => {
  const log = twoImports();

  it("gives back the same log that was saved, and says empty when nothing is stored", () => {
    expect(log.entries.map((entry) => entry.kind)).toEqual(["full", "changes"]);
    const store = memoryStore();
    expect(loadImportLog(store)).toEqual({ status: "empty" });
    saveImportLog(store, log);
    expect(loadImportLog(store)).toEqual({ status: "ok", value: log });
  });

  it("keeps an empty log as a log", () => {
    const store = memoryStore();
    saveImportLog(store, emptyImportLog());
    expect(loadImportLog(store)).toEqual({ status: "ok", value: emptyImportLog() });
  });

  const wrong: [string, string][] = [
    ["text that is not JSON", "{no"],
    ["JSON of another shape", "[]"],
    ["entries that are not a list", JSON.stringify({ version: 1, entries: {} })],
    ["an entry of an unknown kind", JSON.stringify({ version: 1, entries: [{ kind: "other", importedAt: T0 }] })],
    ["a full entry without videos", JSON.stringify({ version: 1, entries: [{ kind: "full", importedAt: T0 }] })],
    ["a version of 0", JSON.stringify({ version: 0, entries: [] })],
  ];
  it.each(wrong)("is unreadable, with a reason, for %s, and leaves it in place", (_name, text) => {
    const store = memoryStore();
    store.setItem(IMPORT_LOG_STORAGE_KEY, text);
    const loaded = loadImportLog(store);
    expect(loaded.status).toBe("unreadable");
    expect(loaded.status === "unreadable" && loaded.reason.length > 10).toBe(true);
    expect(store.getItem(IMPORT_LOG_STORAGE_KEY)).toBe(text);
  });

  it("is unreadable, naming the newer version, for a version newer than this app's, and leaves it in place", () => {
    const text = JSON.stringify({ version: IMPORT_LOG_VERSION + 1, entries: [] });
    const store = memoryStore();
    store.setItem(IMPORT_LOG_STORAGE_KEY, text);
    expect(loadImportLog(store)).toMatchObject({ status: "unreadable", reason: expect.stringContaining("newer version") });
    expect(store.getItem(IMPORT_LOG_STORAGE_KEY)).toBe(text);
  });

  it("does not throw when the browser refuses to read, and lets the store's error through when it cannot write", () => {
    expect(loadImportLog(refusingStore)).toMatchObject({ status: "unreadable" });
    expect(() => saveImportLog(refusingStore, log)).toThrow("quota is full");
  });

  it("clears only the log's key", () => {
    const store = memoryStore();
    saveImportLog(store, log);
    store.setItem(LIBRARY_STORAGE_KEY, "the library");
    clearImportLog(store);
    expect(loadImportLog(store)).toEqual({ status: "empty" });
    expect(store.getItem(LIBRARY_STORAGE_KEY)).toBe("the library");
  });
});
