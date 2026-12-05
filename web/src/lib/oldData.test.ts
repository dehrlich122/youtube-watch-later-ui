import { describe, expect, it } from "vitest";
import { refusingStore } from "./importTestBuilders";
import { OLD_LIST_KEY, OLD_LOG_KEY, readOldData, removeOldData } from "./oldData";
import { memoryStore } from "./storage";

describe("readOldData", () => {
  it("gives both texts exactly as stored, without reading them", () => {
    const store = memoryStore();
    store.setItem(OLD_LIST_KEY, '{ "not": "parsed" }  ');
    store.setItem(OLD_LOG_KEY, "not json at all");
    expect(readOldData(store)).toEqual({ list: '{ "not": "parsed" }  ', log: "not json at all" });
  });

  it("gives the one that is there and null for the other", () => {
    const onlyList = memoryStore();
    onlyList.setItem(OLD_LIST_KEY, "a");
    expect(readOldData(onlyList)).toEqual({ list: "a", log: null });
    const onlyLog = memoryStore();
    onlyLog.setItem(OLD_LOG_KEY, "b");
    expect(readOldData(onlyLog)).toEqual({ list: null, log: "b" });
  });

  it("gives null for both when nothing is there or the store throws", () => {
    expect(readOldData(memoryStore())).toEqual({ list: null, log: null });
    expect(readOldData(refusingStore)).toEqual({ list: null, log: null });
  });
});

describe("removeOldData", () => {
  it("removes both keys and no others, and says nothing", () => {
    const store = memoryStore();
    store.setItem(OLD_LIST_KEY, "a");
    store.setItem(OLD_LOG_KEY, "b");
    store.setItem("wlo.copy", "copy");
    store.setItem("wlo.session", "session");
    expect(removeOldData(store)).toBeNull();
    expect(readOldData(store)).toEqual({ list: null, log: null });
    expect(store.getItem("wlo.copy")).toBe("copy");
    expect(store.getItem("wlo.session")).toBe("session");
  });

  it("is fine when nothing is there", () => {
    expect(removeOldData(memoryStore())).toBeNull();
  });

  it("gives a message when the browser will not remove them", () => {
    expect(removeOldData(refusingStore)).toMatch(/would not let them be removed/);
  });
});
