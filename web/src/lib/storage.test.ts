import { describe, expect, it } from "vitest";
import { libraryOf, refusingStore, storedVideo } from "./importTestBuilders";
import { isStoredLibrary, loadStored, memoryStore } from "./storage";

const library = libraryOf([storedVideo("a", { position: 1, subTopics: ["x"] }), storedVideo("b", { position: 2 })], {
  archive: [storedVideo("old")],
});

const KEY = "wlo.test";

function read(store = memoryStore()) {
  return loadStored(store, KEY, "saved list", 1, "schema", (parsed) => (isStoredLibrary(parsed) ? parsed.library : null));
}

function storeWith(text: string) {
  const store = memoryStore();
  store.setItem(KEY, text);
  return store;
}

describe("loadStored", () => {
  it("gives back what was stored, and is empty when nothing is", () => {
    expect(read(storeWith(JSON.stringify({ schema: 1, library })))).toEqual({ status: "ok", value: library });
    expect(read()).toEqual({ status: "empty" });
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
    const loaded = read(store);
    expect(loaded.status).toBe("unreadable");
    expect(loaded.status === "unreadable" && loaded.reason.length > 10).toBe(true);
    expect(store.getItem(KEY)).toBe(text);
  });

  it("says why when the text is not JSON or the wrong shape", () => {
    expect(read(storeWith("{oops"))).toMatchObject({ reason: expect.stringContaining("not valid JSON") });
    expect(read(storeWith("[]"))).toMatchObject({ reason: expect.stringContaining("not in a shape") });
  });

  it("is unreadable, naming the newer version, for a schema newer than the one asked for, and leaves it in place", () => {
    const text = JSON.stringify({ schema: 2, library, somethingNew: true });
    const store = storeWith(text);
    expect(read(store)).toMatchObject({ status: "unreadable", reason: expect.stringContaining("newer version") });
    expect(store.getItem(KEY)).toBe(text);
  });

  it("does not throw when the browser refuses to read", () => {
    expect(read(refusingStore)).toMatchObject({ status: "unreadable" });
  });
});

describe("memoryStore", () => {
  it("keeps, replaces and removes values", () => {
    const store = memoryStore();
    store.setItem("k", "v");
    store.setItem("k", "w");
    expect(store.getItem("k")).toBe("w");
    store.removeItem("k");
    expect(store.getItem("k")).toBeNull();
  });
});
