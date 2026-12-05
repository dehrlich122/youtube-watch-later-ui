// What the app opens on: the stored list, the sample, or the sample with a line saying the stored list is unreadable.
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "./App";
import { libraryOf, refusingStore, storedVideo } from "./lib/importTestBuilders";
import { LIBRARY_STORAGE_KEY, memoryStore, saveLibrary } from "./lib/storage";

beforeEach(() => window.history.replaceState(null, "", "/"));

describe("starting up", () => {
  it("opens on the stored list, with no sample banner", () => {
    const store = memoryStore();
    saveLibrary(store, libraryOf([storedVideo("aaaaaaaaaaa", { title: "My own talk", lengthSeconds: 600 })]));
    render(<App store={store} />);
    expect(screen.getByText("My own talk")).toBeTruthy();
    expect(screen.queryByText("Sample data")).toBeNull();
    expect(screen.getByRole("link", { name: "Import" })).toBeTruthy();
  });

  it("opens on the sample when nothing is stored", () => {
    render(<App store={memoryStore()} />);
    expect(screen.getByText("Sample data")).toBeTruthy();
    expect(screen.queryByText(/could not be read/)).toBeNull();
  });

  it("opens on the sample and says why when the stored list cannot be read", () => {
    const store = memoryStore();
    store.setItem(LIBRARY_STORAGE_KEY, "{not json");
    render(<App store={store} />);
    expect(screen.getByText("Sample data")).toBeTruthy();
    expect(screen.getByText(/The saved list could not be read, so the sample is shown\..*not valid JSON/)).toBeTruthy();
    // Reading never deletes what is there.
    expect(store.getItem(LIBRARY_STORAGE_KEY)).toBe("{not json");
  });

  it("opens on the sample with a line when storage is blocked", () => {
    render(<App store={refusingStore} />);
    expect(screen.getByText("Sample data")).toBeTruthy();
    expect(screen.getByText(/could not be read/)).toBeTruthy();
  });
});
