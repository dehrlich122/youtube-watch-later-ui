// The stored list and log as the page holds them: what an unreadable log offers, and following another tab's writes.
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { IMPORT_LOG_STORAGE_KEY, saveImportLog } from "./importLog";
import { libraryOf, payloadOf, refusingStore, storedVideo, T0, T1 } from "./importTestBuilders";
import { LIBRARY_STORAGE_KEY, loadLibrary, memoryStore, saveLibrary } from "./storage";
import { useLibrary } from "./useLibrary";

const FIRST = payloadOf([{ id: "aaaaaaaaaaa" }, { id: "bbbbbbbbbbb" }]);

/** What another tab does: writes the store, then the browser tells this tab with a `storage` event. */
function otherTabWrites(key: string | null) {
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key }));
  });
}

describe("Rb1: an unreadable log", () => {
  it("is reported with its reason and its text, and the log is empty for the page", () => {
    const store = memoryStore();
    store.setItem(IMPORT_LOG_STORAGE_KEY, "{not json");
    const { result } = renderHook(() => useLibrary(store));
    expect(result.current.log.entries).toEqual([]);
    expect(result.current.logProblem?.reason).toMatch(/not valid JSON/);
    expect(result.current.logProblem?.text).toBe("{not json");
  });

  it("is not reported when the log is fine or absent", () => {
    const store = memoryStore();
    expect(renderHook(() => useLibrary(store)).result.current.logProblem).toBeNull();
    saveImportLog(store, { version: 1, entries: [] });
    expect(renderHook(() => useLibrary(store)).result.current.logProblem).toBeNull();
  });

  it("has no text to offer when the browser will not give it out", () => {
    const { result } = renderHook(() => useLibrary(refusingStore));
    expect(result.current.logProblem).not.toBeNull();
    expect(result.current.logProblem?.text).toBeNull();
  });

  it("keeps the stored text through an import, and starts a full entry after a new log is started", () => {
    const store = memoryStore();
    store.setItem(IMPORT_LOG_STORAGE_KEY, "{not json");
    const { result } = renderHook(() => useLibrary(store));
    act(() => void result.current.receive(FIRST, "tab"));
    expect(store.getItem(IMPORT_LOG_STORAGE_KEY)).toBe("{not json");
    expect(result.current.logProblem?.text).toBe("{not json");
    expect(result.current.library?.videos).toHaveLength(2);

    let failed: string | null = "not run";
    act(() => {
      failed = result.current.startNewLog();
    });
    expect(failed).toBeNull();
    expect(store.getItem(IMPORT_LOG_STORAGE_KEY)).toBeNull();
    expect(result.current.logProblem).toBeNull();

    act(() => void result.current.receive(payloadOf([{ id: "aaaaaaaaaaa" }]), "tab"));
    expect(result.current.log.entries.map((entry) => entry.kind)).toEqual(["full"]);
    expect(result.current.logProblem).toBeNull();
  });

  it("says so when the browser would not remove the log", () => {
    const base = memoryStore();
    base.setItem(IMPORT_LOG_STORAGE_KEY, "{not json");
    const store = {
      ...base,
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    const { result } = renderHook(() => useLibrary(store));
    let failed: string | null = null;
    act(() => {
      failed = result.current.startNewLog();
    });
    expect(failed).toMatch(/would not/);
    expect(result.current.logProblem).not.toBeNull();
    expect(base.getItem(IMPORT_LOG_STORAGE_KEY)).toBe("{not json");
  });
});

describe("Rb2: another tab's import", () => {
  it("Rb2: an import in another tab shows without a reload", () => {
    const store = memoryStore();
    const { result } = renderHook(() => useLibrary(store));
    expect(result.current.library).toBeNull();
    expect(result.current.log.entries).toHaveLength(0);

    saveLibrary(store, libraryOf([storedVideo("aaaaaaaaaaa"), storedVideo("bbbbbbbbbbb")]));
    saveImportLog(store, { version: 1, entries: [{ kind: "full", importedAt: T0, videos: [] } as never] });
    otherTabWrites(LIBRARY_STORAGE_KEY);
    expect(result.current.library?.videos).toHaveLength(2);
    expect(result.current.log.entries).toHaveLength(0);
    otherTabWrites(IMPORT_LOG_STORAGE_KEY);
    expect(result.current.log.entries).toHaveLength(1);
  });

  it("takes a changed list over an old one, and an unreadable one over both", () => {
    const store = memoryStore();
    saveLibrary(store, libraryOf([storedVideo("aaaaaaaaaaa")]));
    const { result } = renderHook(() => useLibrary(store));
    saveLibrary(store, libraryOf([storedVideo("aaaaaaaaaaa"), storedVideo("zzzzzzzzzzz")], { lastImportedAt: T1 }));
    otherTabWrites(LIBRARY_STORAGE_KEY);
    expect(result.current.library?.videos).toHaveLength(2);
    store.setItem(LIBRARY_STORAGE_KEY, "{not json");
    otherTabWrites(LIBRARY_STORAGE_KEY);
    expect(result.current.library).toBeNull();
    expect(result.current.unreadable).toMatch(/not valid JSON/);
  });

  it("follows the other tab forgetting the list, clearing the log, or the whole store being cleared (a null key)", () => {
    const store = memoryStore();
    saveLibrary(store, libraryOf([storedVideo("aaaaaaaaaaa")]));
    saveImportLog(store, { version: 1, entries: [{ kind: "full", importedAt: T0, videos: [] } as never] });
    const { result } = renderHook(() => useLibrary(store));
    expect(result.current.library).not.toBeNull();
    expect(result.current.log.entries).toHaveLength(1);

    store.removeItem(LIBRARY_STORAGE_KEY);
    otherTabWrites(LIBRARY_STORAGE_KEY);
    expect(result.current.library).toBeNull();
    expect(result.current.log.entries).toHaveLength(1);

    saveLibrary(store, libraryOf([storedVideo("aaaaaaaaaaa")]));
    otherTabWrites(null);
    expect(result.current.library).not.toBeNull();
    store.removeItem(LIBRARY_STORAGE_KEY);
    store.removeItem(IMPORT_LOG_STORAGE_KEY);
    otherTabWrites(null);
    expect(result.current.library).toBeNull();
    expect(result.current.log.entries).toHaveLength(0);
  });

  it("changes nothing for an event about another key", () => {
    const store = memoryStore();
    const { result } = renderHook(() => useLibrary(store));
    saveLibrary(store, libraryOf([storedVideo("aaaaaaaaaaa")]));
    otherTabWrites("some.other.key");
    expect(result.current.library).toBeNull();
    expect(loadLibrary(store).status).toBe("ok");
  });

  it("stops listening when the page goes away", () => {
    const added = vi.spyOn(window, "addEventListener");
    const removed = vi.spyOn(window, "removeEventListener");
    const { unmount } = renderHook(() => useLibrary(memoryStore()));
    const handler = added.mock.calls.find((call) => call[0] === "storage")?.[1];
    expect(handler).toBeTypeOf("function");
    expect(removed).not.toHaveBeenCalledWith("storage", handler);
    unmount();
    expect(removed).toHaveBeenCalledWith("storage", handler);
    vi.restoreAllMocks();
  });
});
