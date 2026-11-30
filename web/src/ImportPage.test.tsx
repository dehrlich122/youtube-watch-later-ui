// The Import page through `App`, with a memory store and a fake opener. Every video here is invented.
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { HANDOFF_MESSAGES, YOUTUBE_ORIGIN } from "shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { libraryOf, payloadOf, refusingStore, storedVideo, T0 } from "./lib/importTestBuilders";
import { LIBRARY_STORAGE_KEY, type KeyValueStore, loadLibrary, memoryStore, saveLibrary } from "./lib/storage";
import { IMPORT_LOG_STORAGE_KEY } from "./lib/importLog";

const LINK = "javascript:void(0)/*bookmarklet*/";
const FIRST = payloadOf([
  { id: "aaaaaaaaaaa", title: "Zeta talk", channelName: "Chan One", lengthSeconds: 600 },
  { id: "bbbbbbbbbbb", title: "Mid talk", lengthSeconds: 1500 },
  { id: "ccccccccccc", title: "Gone video", unavailable: true },
]);

let opener: { postMessage: ReturnType<typeof vi.fn> } | null;

beforeEach(() => {
  window.history.replaceState(null, "", "/#import");
  opener = { postMessage: vi.fn() };
  Object.defineProperty(window, "opener", { value: opener, configurable: true, writable: true });
});
afterEach(() => {
  window.history.replaceState(null, "", "/");
  Object.defineProperty(window, "opener", { value: null, configurable: true, writable: true });
  vi.restoreAllMocks();
});

function renderImport(store: KeyValueStore = memoryStore(), link = LINK) {
  render(<App store={store} bookmarkletLink={link} />);
  return store;
}

/** Delivers a message to the page as the browser would: from an origin, with a source window to reply to. */
function send(data: unknown, origin = YOUTUBE_ORIGIN) {
  const source = { postMessage: vi.fn() };
  const event = new MessageEvent("message", { data, origin });
  Object.defineProperty(event, "source", { value: source });
  act(() => {
    window.dispatchEvent(event);
  });
  return source;
}

const sendList = (payload: unknown = FIRST) => send({ type: HANDOFF_MESSAGES.list, payload });
const paste = (text: string) => {
  fireEvent.change(screen.getByLabelText("Copied list"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Import pasted list" }));
};

describe("the Import page", () => {
  it("opens from #import with the instructions, the link to drag and a way back", () => {
    renderImport();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Import");
    const link = screen.getByRole("link", { name: "Import Watch Later" });
    expect(link.getAttribute("href")).toBe(LINK);
    expect(document.querySelectorAll("ol li")).toHaveLength(4);
    expect(screen.getByRole("link", { name: "Back to the list" })).toBeTruthy();
  });

  it("does nothing harmful when the link is clicked on the app's own page", () => {
    renderImport();
    expect(fireEvent.click(screen.getByRole("link", { name: "Import Watch Later" }))).toBe(false);
  });

  it("says the link is not available when the build has none", () => {
    renderImport(memoryStore(), "");
    expect(screen.queryByRole("link", { name: "Import Watch Later" })).toBeNull();
    expect(screen.getByText("The bookmark link is not available in this build.")).toBeTruthy();
  });

  it("goes to the list and back from the header, keeping the query", () => {
    window.history.replaceState(null, "", "/?q=zeta#import");
    renderImport();
    fireEvent.click(screen.getByRole("link", { name: "Back to the list" }));
    expect(window.location.hash).toBe("");
    expect(window.location.search).toBe("?q=zeta");
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("zeta");
    fireEvent.click(screen.getByRole("link", { name: "Import" }));
    expect(window.location.hash).toBe("#import");
    expect(window.location.search).toBe("?q=zeta");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Import");
  });
});

describe("receiving by tab", () => {
  it("posts ready to the opener with YouTube's origin as the target", () => {
    renderImport();
    expect(opener?.postMessage).toHaveBeenCalledWith({ type: HANDOFF_MESSAGES.ready }, YOUTUBE_ORIGIN);
  });

  it("posts nothing without an opener, and still shows the instructions", () => {
    Object.defineProperty(window, "opener", { value: null, configurable: true, writable: true });
    renderImport();
    expect(opener?.postMessage).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Import Watch Later" })).toBeTruthy();
  });

  it("shows progress with and without a total", () => {
    renderImport();
    send({ type: HANDOFF_MESSAGES.progress, loaded: 300, total: 1204 });
    expect(screen.getByText("Reading your list: 300 of 1,204")).toBeTruthy();
    send({ type: HANDOFF_MESSAGES.progress, loaded: 450 });
    expect(screen.getByText("Reading your list: 450")).toBeTruthy();
    expect(screen.getByText("Reading your list: 450").getAttribute("aria-live")).toBe("polite");
  });

  it("shows the bookmarklet's error message and moves focus to it", () => {
    renderImport();
    send({ type: HANDOFF_MESSAGES.error, message: "This is not the Watch Later page." });
    const box = screen.getByText("This is not the Watch Later page.").closest("section");
    expect(box).toBeTruthy();
    expect(document.activeElement).toBe(box);
  });

  it("imports the list: summary, focus, reply, stored list, and the list shown at once", () => {
    const store = renderImport();
    const source = sendList();
    const summary = screen.getByRole("heading", { name: "Your list is imported" }).closest("section");
    expect(document.activeElement).toBe(summary);
    expect(within(summary as HTMLElement).getByText("Found 3 videos on Watch Later. Your list is ready.")).toBeTruthy();
    expect(within(summary as HTMLElement).getByText("1 video is private or deleted, so it is not shown.")).toBeTruthy();
    expect(source.postMessage).toHaveBeenCalledWith({ type: HANDOFF_MESSAGES.received, accepted: true, reasons: [] }, YOUTUBE_ORIGIN);
    const stored = loadLibrary(store);
    expect(stored.status === "ok" && stored.value.videos).toHaveLength(3);
    expect(screen.getByText(/holds 2 videos/)).toBeTruthy();

    fireEvent.click(screen.getByRole("link", { name: /See your list/ }));
    expect(screen.getByText("Zeta talk")).toBeTruthy();
    expect(screen.queryByText("Sample data")).toBeNull();
  });

  it("refuses a list the checker refuses: nothing stored, reasons shown, reply says no", () => {
    const store = renderImport();
    const source = sendList({ version: 1, videos: [] });
    expect(screen.getByRole("heading", { name: "That list could not be read" })).toBeTruthy();
    expect(source.postMessage).toHaveBeenCalledTimes(1);
    const [reply, target] = source.postMessage.mock.calls[0] as [{ accepted: boolean; reasons: string[] }, string];
    expect(reply.accepted).toBe(false);
    expect(reply.reasons.length).toBeGreaterThan(0);
    expect(target).toBe(YOUTUBE_ORIGIN);
    expect(loadLibrary(store).status).toBe("empty");
    expect(screen.getByText(reply.reasons[0] as string)).toBeTruthy();
  });

  it("shows only the first few reasons and counts the rest", () => {
    renderImport();
    sendList(payloadOf([{ id: "bad" }, { id: "also-bad" }, { id: "worse" }], { exportedAt: "x", pagePath: "y", scrapeMs: -1 }));
    expect(screen.getByText(/^And \d+ more\.$/)).toBeTruthy();
  });

  it("ignores a message from another origin or of another shape, with no reply", () => {
    const store = renderImport();
    const source = send({ type: HANDOFF_MESSAGES.list, payload: FIRST }, "https://www.youtube.com.evil.example");
    send({ type: "other" });
    send("wlo:list");
    expect(source.postMessage).not.toHaveBeenCalled();
    expect(loadLibrary(store).status).toBe("empty");
    expect(screen.queryByRole("heading", { name: "Your list is imported" })).toBeNull();
  });

  it("says the import did not happen when the list cannot be saved, and replies no", () => {
    renderImport(refusingStore);
    const source = sendList();
    expect(screen.getByRole("heading", { name: "Your list was not saved" })).toBeTruthy();
    expect(source.postMessage.mock.calls[0]?.[0]).toMatchObject({ accepted: false });
    // The sample is still what the list shows.
    fireEvent.click(screen.getByRole("link", { name: "Back to the list" }));
    expect(screen.getByText("Sample data")).toBeTruthy();
  });

  it("shows the summary and one line about the log when only the log cannot be saved", () => {
    const base = memoryStore();
    const store: KeyValueStore = {
      ...base,
      setItem: (key, value) => {
        if (key === IMPORT_LOG_STORAGE_KEY) throw new Error("quota is full");
        base.setItem(key, value);
      },
    };
    renderImport(store);
    const source = sendList();
    expect(screen.getByRole("heading", { name: "Your list is imported" })).toBeTruthy();
    expect(screen.getByText(/import log could not be saved/)).toBeTruthy();
    expect(source.postMessage.mock.calls[0]?.[0]).toMatchObject({ accepted: true });
    expect(loadLibrary(base).status).toBe("ok");
  });

  it("words a second import by what changed", () => {
    const store = memoryStore();
    saveLibrary(store, libraryOf([storedVideo("aaaaaaaaaaa", { position: 1 }), storedVideo("zzzzzzzzzzz", { position: 2 })]));
    renderImport(store);
    sendList(payloadOf([{ id: "aaaaaaaaaaa" }, { id: "bbbbbbbbbbb" }]));
    expect(screen.getByText("1 video added since your last import.")).toBeTruthy();
    expect(screen.getByText("1 video no longer on Watch Later, so it was taken off your list.")).toBeTruthy();
    expect(screen.queryByText(/0 removed/)).toBeNull();
  });
});

describe("the paste box", () => {
  it("imports pasted text the same way, as paste in the log", () => {
    const store = renderImport();
    paste(JSON.stringify(FIRST));
    expect(screen.getByRole("heading", { name: "Your list is imported" })).toBeTruthy();
    expect(loadLibrary(store).status).toBe("ok");
    expect(JSON.parse(store.getItem(IMPORT_LOG_STORAGE_KEY) as string).entries[0].via).toBe("paste");
  });

  it("says plainly that text which is not JSON is not a list", () => {
    const store = renderImport();
    paste("not a list");
    expect(screen.getByText(/not a list from the bookmarklet/)).toBeTruthy();
    expect(loadLibrary(store).status).toBe("empty");
  });

  it("refuses JSON of the wrong shape", () => {
    renderImport();
    paste("{}");
    expect(screen.getByRole("heading", { name: "That list could not be read" })).toBeTruthy();
  });
});

describe("forgetting and the log", () => {
  const withList = () => {
    const store = memoryStore();
    saveLibrary(store, libraryOf([storedVideo("aaaaaaaaaaa", { title: "Kept talk" })], { lastImportedAt: T0 }));
    return store;
  };

  it("shows when the list was imported and how many videos it holds", () => {
    renderImport(withList());
    expect(screen.getByText(/last imported/)).toBeTruthy();
    expect(screen.getByText(/It holds 1 video\./)).toBeTruthy();
  });

  it("asks first, then forgets the list, keeps the log and brings the sample back", () => {
    const store = withList();
    store.setItem(IMPORT_LOG_STORAGE_KEY, JSON.stringify({ version: 1, entries: [] }));
    renderImport(store);
    fireEvent.click(screen.getByRole("button", { name: "Forget this list" }));
    expect(store.getItem(LIBRARY_STORAGE_KEY)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(screen.getByRole("button", { name: "Forget this list" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Forget this list" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, forget it" }));
    expect(store.getItem(LIBRARY_STORAGE_KEY)).toBeNull();
    expect(store.getItem(IMPORT_LOG_STORAGE_KEY)).not.toBeNull();
    expect(screen.getByText(/The import log was kept/)).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Back to the list" }));
    expect(screen.getByText("Sample data")).toBeTruthy();
  });

  it("downloads the log as a JSON file named for the day, and sends nothing", () => {
    const store = renderImport();
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    let blob: Blob | undefined;
    URL.createObjectURL = vi.fn((made: Blob) => {
      blob = made;
      return "blob:fake";
    });
    URL.revokeObjectURL = vi.fn();
    let name = "";
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      name = this.download;
    });
    expect(screen.queryByRole("button", { name: "Download import log" })).toBeNull();
    paste(JSON.stringify(FIRST));
    fireEvent.click(screen.getByRole("button", { name: "Download import log" }));
    expect(name).toMatch(/^watch-later-import-log-\d{4}-\d{2}-\d{2}\.json$/);
    expect(blob?.type).toBe("application/json");
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:fake");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(store.getItem(IMPORT_LOG_STORAGE_KEY)).not.toBeNull();
    vi.unstubAllGlobals();
  });

  it("downloads exactly the stored log's text", async () => {
    const store = renderImport();
    paste(JSON.stringify(FIRST));
    let blob: Blob | undefined;
    URL.createObjectURL = vi.fn((made: Blob) => {
      blob = made;
      return "blob:fake";
    });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    fireEvent.click(screen.getByRole("button", { name: "Download import log" }));
    const text = await (blob as Blob).text();
    expect(JSON.parse(text)).toEqual(JSON.parse(store.getItem(IMPORT_LOG_STORAGE_KEY) as string));
    expect(text).toContain('\n  "entries"');
  });
});
