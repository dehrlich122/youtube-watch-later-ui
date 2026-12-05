import { describe, expect, it } from "vitest";
import { libraryOf, refusingStore, storedVideo } from "./importTestBuilders";
import { clearLibraryCopy, COPY_STORAGE_KEY, copyOf, loadLibraryCopy, saveLibraryCopy } from "./libraryCopy";
import { OLD_LIST_KEY } from "./oldData";
import { memoryStore } from "./storage";

const EMAIL = "reader@example.com";
const LIST = libraryOf([storedVideo("aaaaaaaaaaa"), storedVideo("bbbbbbbbbbb", { enrichment: "found" })]);

describe("the stored copy", () => {
  it("round-trips a copy with a list, and one for an account that has never imported (no library property)", () => {
    const store = memoryStore();
    saveLibraryCopy(store, copyOf(EMAIL, LIST, 1));
    expect(loadLibraryCopy(store, EMAIL)).toEqual({ schema: 1, email: EMAIL, library: LIST, awaitingEnrichment: 1 });
    saveLibraryCopy(store, copyOf(EMAIL, undefined, 0));
    const empty = loadLibraryCopy(store, EMAIL);
    expect(empty).toEqual({ schema: 1, email: EMAIL, awaitingEnrichment: 0 });
    expect(empty && "library" in empty).toBe(false);
    expect(store.getItem(COPY_STORAGE_KEY)).not.toContain("null");
  });

  it("is null when nothing is stored", () => {
    expect(loadLibraryCopy(memoryStore(), EMAIL)).toBeNull();
  });

  it("is null for another account's copy, whatever the case of the email, and leaves it in the store", () => {
    const store = memoryStore();
    saveLibraryCopy(store, copyOf(EMAIL, LIST, 0));
    expect(loadLibraryCopy(store, "someone.else@example.com")).toBeNull();
    expect(loadLibraryCopy(store, "Reader@Example.com")).not.toBeNull();
    expect(store.getItem(COPY_STORAGE_KEY)).not.toBeNull();
  });

  it("is null when unreadable: not JSON, wrong shape, a bad count, a list that is not a list", () => {
    const store = memoryStore();
    for (const text of [
      "{not json",
      "[]",
      '"text"',
      JSON.stringify({ schema: 1, email: 5, awaitingEnrichment: 0 }),
      JSON.stringify({ schema: 1, email: EMAIL, awaitingEnrichment: -1 }),
      JSON.stringify({ schema: 1, email: EMAIL, awaitingEnrichment: 1.5 }),
      JSON.stringify({ schema: 1, email: EMAIL }),
      JSON.stringify({ schema: 1, email: EMAIL, library: { videos: "no", updatedAt: "x" }, awaitingEnrichment: 0 }),
      JSON.stringify({ schema: 1, email: EMAIL, library: null, awaitingEnrichment: 0 }),
    ]) {
      store.setItem(COPY_STORAGE_KEY, text);
      expect(loadLibraryCopy(store, EMAIL), text).toBeNull();
    }
  });

  it("is null for a copy of a newer schema", () => {
    const store = memoryStore();
    store.setItem(COPY_STORAGE_KEY, JSON.stringify({ ...copyOf(EMAIL, LIST, 0), schema: 2 }));
    expect(loadLibraryCopy(store, EMAIL)).toBeNull();
  });

  it("never reads or touches the M2 list's key", () => {
    const store = memoryStore();
    store.setItem(OLD_LIST_KEY, "m2 list");
    expect(loadLibraryCopy(store, EMAIL)).toBeNull();
    saveLibraryCopy(store, copyOf(EMAIL, LIST, 0));
    clearLibraryCopy(store);
    expect(store.getItem(OLD_LIST_KEY)).toBe("m2 list");
  });

  it("clears the copy", () => {
    const store = memoryStore();
    saveLibraryCopy(store, copyOf(EMAIL, LIST, 0));
    clearLibraryCopy(store);
    expect(store.getItem(COPY_STORAGE_KEY)).toBeNull();
  });

  it("never throws when the store throws on get, set or remove", () => {
    expect(loadLibraryCopy(refusingStore, EMAIL)).toBeNull();
    expect(() => saveLibraryCopy(refusingStore, copyOf(EMAIL, LIST, 0))).not.toThrow();
    expect(() => clearLibraryCopy(refusingStore)).not.toThrow();
  });
});
