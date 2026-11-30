import { describe, expect, it } from "vitest";
import { IMPORT_LOG_STORAGE_KEY } from "./importLog";
import { libraryOf, refusingStore, storedVideo } from "./importTestBuilders";
import {
  forgetLibrary,
  LIBRARY_SCHEMA_VERSION,
  LIBRARY_STORAGE_KEY,
  loadLibrary,
  memoryStore,
  saveLibrary,
} from "./storage";

const library = libraryOf([storedVideo("a", { position: 1, subTopics: ["x"] }), storedVideo("b", { position: 2 })], {
  archive: [storedVideo("old")],
});

function storeWith(text: string) {
  const store = memoryStore();
  store.setItem(LIBRARY_STORAGE_KEY, text);
  return store;
}

describe("saveLibrary and loadLibrary", () => {
  it("gives back the same library that was saved", () => {
    const store = memoryStore();
    saveLibrary(store, library);
    expect(loadLibrary(store)).toEqual({ status: "ok", value: library });
  });

  it("writes the current schema version around the library", () => {
    const store = memoryStore();
    saveLibrary(store, library);
    expect(JSON.parse(store.getItem(LIBRARY_STORAGE_KEY) ?? "")).toEqual({ schema: LIBRARY_SCHEMA_VERSION, library });
  });

  it("replaces what was there", () => {
    const store = memoryStore();
    saveLibrary(store, library);
    saveLibrary(store, libraryOf([]));
    expect(loadLibrary(store)).toEqual({ status: "ok", value: libraryOf([]) });
  });

  it("lets the store's error through when it cannot write", () => {
    expect(() => saveLibrary(refusingStore, library)).toThrow("quota is full");
  });
});

describe("loadLibrary: nothing readable", () => {
  it("says empty when nothing is stored", () => {
    expect(loadLibrary(memoryStore())).toEqual({ status: "empty" });
  });

  const wrong: [string, string][] = [
    ["text that is not JSON", "{not json"],
    ["JSON that is not an object", "[1, 2]"],
    ["JSON null", "null"],
    ["a missing schema", JSON.stringify({ library })],
    ["a schema of 0", JSON.stringify({ schema: 0, library })],
    ["a missing library", JSON.stringify({ schema: 1 })],
    ["videos that are not a list", JSON.stringify({ schema: 1, library: { videos: {}, updatedAt: "x" } })],
    ["a video without an id", JSON.stringify({ schema: 1, library: { videos: [{ title: "t" }], updatedAt: "x" } })],
    ["a bad archive", JSON.stringify({ schema: 1, library: { ...library, archive: "no" } })],
  ];
  it.each(wrong)("is unreadable, with a reason, for %s, and leaves it in place", (_name, text) => {
    const store = storeWith(text);
    const loaded = loadLibrary(store);
    expect(loaded.status).toBe("unreadable");
    expect(loaded.status === "unreadable" && loaded.reason.length > 10).toBe(true);
    expect(store.getItem(LIBRARY_STORAGE_KEY)).toBe(text);
  });

  it("says why when the text is not JSON or the wrong shape", () => {
    const notJson = loadLibrary(storeWith("{oops"));
    const wrongShape = loadLibrary(storeWith("[]"));
    expect(notJson).toMatchObject({ reason: expect.stringContaining("not valid JSON") });
    expect(wrongShape).toMatchObject({ reason: expect.stringContaining("not in a shape") });
  });

  it("is unreadable, naming the newer version, for a schema newer than this app's, and leaves it in place", () => {
    const text = JSON.stringify({ schema: LIBRARY_SCHEMA_VERSION + 1, library, somethingNew: true });
    const store = storeWith(text);
    const loaded = loadLibrary(store);
    expect(loaded).toMatchObject({ status: "unreadable", reason: expect.stringContaining("newer version") });
    expect(store.getItem(LIBRARY_STORAGE_KEY)).toBe(text);
  });

  it("does not throw when the browser refuses to read", () => {
    expect(loadLibrary(refusingStore)).toMatchObject({ status: "unreadable" });
  });
});

describe("forgetLibrary", () => {
  it("removes the library and leaves the import log's key alone", () => {
    const store = memoryStore();
    saveLibrary(store, library);
    store.setItem(IMPORT_LOG_STORAGE_KEY, "the log");
    forgetLibrary(store);
    expect(loadLibrary(store)).toEqual({ status: "empty" });
    expect(store.getItem(IMPORT_LOG_STORAGE_KEY)).toBe("the log");
  });

  it("does nothing when nothing is stored", () => {
    const store = memoryStore();
    forgetLibrary(store);
    expect(loadLibrary(store)).toEqual({ status: "empty" });
  });
});
