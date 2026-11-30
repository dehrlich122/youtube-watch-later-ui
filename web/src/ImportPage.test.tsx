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
    expect(within(summary as HTMLElement).getByText("Read 3 videos on Watch Later. Your list is ready.")).toBeTruthy();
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

describe("Rb1: a stored log that cannot be read", () => {
  const STORED = '{"version": 99, "entries": [], "note": "written by a newer app"}';
  const withBadLog = () => {
    const store = memoryStore();
    store.setItem(IMPORT_LOG_STORAGE_KEY, STORED);
    return store;
  };
  /** Clicks a download button and returns the text the browser was asked to save. */
  async function downloaded(name: string): Promise<string> {
    let blob: Blob | undefined;
    URL.createObjectURL = vi.fn((made: Blob) => {
      blob = made;
      return "blob:fake";
    });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    fireEvent.click(screen.getByRole("button", { name }));
    return (blob as Blob).text();
  }

  it("Rb1: offers the reason, the log as it is, and a new log, instead of the download", () => {
    renderImport(withBadLog());
    expect(screen.getByText(/newer version of this app/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download the log as it is" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start a new log" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Download import log" })).toBeNull();
  });

  it("Rb1: the download is the stored text, character for character", async () => {
    renderImport(withBadLog());
    expect(await downloaded("Download the log as it is")).toBe(STORED);
  });

  it("Rb1: an import saves the list, says the log was not added to, and leaves the stored text alone", () => {
    const store = renderImport(withBadLog());
    paste(JSON.stringify(FIRST));
    expect(screen.getByText("The import log could not be read, so this import was not added to it.")).toBeTruthy();
    expect(screen.queryByText(/could not be saved/)).toBeNull();
    expect(loadLibrary(store).status).toBe("ok");
    expect(store.getItem(IMPORT_LOG_STORAGE_KEY)).toBe(STORED);
    expect(screen.getByRole("button", { name: "Download the log as it is" })).toBeTruthy();
  });

  it("Rb1: starting a new log asks first, and then imports are logged again, starting with a full entry", () => {
    const store = renderImport(withBadLog());
    paste(JSON.stringify(FIRST));
    fireEvent.click(screen.getByRole("button", { name: "Start a new log" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep the old log" }));
    expect(store.getItem(IMPORT_LOG_STORAGE_KEY)).toBe(STORED);
    fireEvent.click(screen.getByRole("button", { name: "Start a new log" }));
    expect(store.getItem(IMPORT_LOG_STORAGE_KEY)).toBe(STORED);
    fireEvent.click(screen.getByRole("button", { name: "Yes, start a new log" }));
    expect(store.getItem(IMPORT_LOG_STORAGE_KEY)).toBeNull();
    expect(screen.queryByRole("button", { name: "Start a new log" })).toBeNull();
    expect(screen.getByRole("status").textContent).toMatch(/old log was removed/);

    paste(JSON.stringify(payloadOf([{ id: "aaaaaaaaaaa" }, { id: "bbbbbbbbbbb" }])));
    const entries = JSON.parse(store.getItem(IMPORT_LOG_STORAGE_KEY) as string).entries;
    expect(entries.map((entry: { kind: string }) => entry.kind)).toEqual(["full"]);
    expect(screen.getByRole("button", { name: "Download import log" })).toBeTruthy();
  });
});

describe("Rb4 and Rb5: focus and announcements in the stored block", () => {
  const withList = () => {
    const store = memoryStore();
    saveLibrary(store, libraryOf([storedVideo("aaaaaaaaaaa", { title: "Kept talk" })], { lastImportedAt: T0 }));
    return store;
  };
  const withListAndBadLog = () => {
    const store = withList();
    store.setItem(IMPORT_LOG_STORAGE_KEY, "{not json");
    return store;
  };

  it("Rb4: asking moves focus to Keep it, Keep it gives it back to Forget this list", () => {
    renderImport(withList());
    fireEvent.click(screen.getByRole("button", { name: "Forget this list" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep it" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Forget this list" }));
  });

  it("Rb4: after Yes, forget it, focus is on the message that says so", () => {
    renderImport(withList());
    fireEvent.click(screen.getByRole("button", { name: "Forget this list" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, forget it" }));
    const message = screen.getByRole("status");
    expect(message.textContent).toMatch(/Your list was forgotten/);
    expect(message.getAttribute("tabindex")).toBe("-1");
    expect(document.activeElement).toBe(message);
  });

  it("Rb4: the same for starting a new log", () => {
    renderImport(withListAndBadLog());
    fireEvent.click(screen.getByRole("button", { name: "Start a new log" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep the old log" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep the old log" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Start a new log" }));
    fireEvent.click(screen.getByRole("button", { name: "Start a new log" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, start a new log" }));
    expect(document.activeElement).toBe(screen.getByRole("status"));
  });

  it("Rb5: the status element is there before anything is said, and the forgotten message goes when a list is stored again", () => {
    const store = withList();
    renderImport(store);
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Forget this list" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, forget it" }));
    expect(screen.getByRole("status")).toBe(status);
    expect(status.textContent).toMatch(/Your list was forgotten/);

    paste(JSON.stringify(FIRST));
    expect(screen.getByRole("status")).toBe(status);
    expect(status.textContent).toBe("");
    expect(screen.queryByText(/Your list was forgotten/)).toBeNull();
    expect(screen.getByText(/It holds 2 videos\./)).toBeTruthy();
  });
});

describe("Rb3: the hand-off outlives the Import page", () => {
  it("Rb3: a list that arrives while the list page shows is imported, shown at once, and summarised on the Import page", () => {
    window.history.replaceState(null, "", "/");
    const store = renderImport();
    expect(screen.getByText("Sample data")).toBeTruthy();

    const source = sendList();
    expect(screen.queryByText("Sample data")).toBeNull();
    expect(screen.getByText("Zeta talk")).toBeTruthy();
    expect(document.querySelectorAll("article")).toHaveLength(2);
    expect(source.postMessage).toHaveBeenCalledWith({ type: HANDOFF_MESSAGES.received, accepted: true, reasons: [] }, YOUTUBE_ORIGIN);
    expect(loadLibrary(store).status).toBe("ok");

    fireEvent.click(screen.getByRole("link", { name: "Import" }));
    expect(screen.getByRole("heading", { name: "Your list is imported" })).toBeTruthy();
    expect(screen.getByText("Read 3 videos on Watch Later. Your list is ready.")).toBeTruthy();
  });

  it("Rb3: progress that arrives on the list page is there when the Import page opens", () => {
    window.history.replaceState(null, "", "/");
    renderImport();
    send({ type: HANDOFF_MESSAGES.progress, loaded: 40, total: 131 });
    fireEvent.click(screen.getByRole("link", { name: "Import" }));
    expect(screen.getByText("Reading your list: 40 of 131")).toBeTruthy();
  });

  it("Rb3: ready is posted once when the app loads, not on each visit to the Import page", () => {
    window.history.replaceState(null, "", "/");
    renderImport();
    expect(opener?.postMessage).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("link", { name: "Import" }));
    fireEvent.click(screen.getByRole("link", { name: "Back to the list" }));
    fireEvent.click(screen.getByRole("link", { name: "Import" }));
    expect(opener?.postMessage).toHaveBeenCalledTimes(1);
  });

  it("Rb3: a list that is refused on the list page is reported on the Import page", () => {
    window.history.replaceState(null, "", "/");
    renderImport();
    const source = sendList({ version: 1, videos: [] });
    expect(source.postMessage.mock.calls[0]?.[0]).toMatchObject({ accepted: false });
    fireEvent.click(screen.getByRole("link", { name: "Import" }));
    expect(screen.getByRole("heading", { name: "That list could not be read" })).toBeTruthy();
  });
});

describe("Rb2: another tab's import", () => {
  it("Rb2: an import in another tab shows on both pages without a reload", () => {
    const store = renderImport();
    expect(screen.getByText("No list has been imported in this browser yet.")).toBeTruthy();
    saveLibrary(store, libraryOf([storedVideo("aaaaaaaaaaa", { title: "From the other tab" })], { lastImportedAt: T0 }));
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: LIBRARY_STORAGE_KEY }));
    });
    expect(screen.getByText(/It holds 1 video\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Back to the list" }));
    expect(screen.getByText("From the other tab")).toBeTruthy();
    expect(screen.queryByText("Sample data")).toBeNull();
  });
});

describe("Rd: the status outlives the Import page", () => {
  const imported = "Your list is imported";
  const forgetTheList = () => {
    fireEvent.click(screen.getByRole("button", { name: "Forget this list" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, forget it" }));
  };

  it("Rd1: forgetting the list clears the import summary", () => {
    renderImport();
    sendList();
    expect(screen.getByRole("heading", { name: imported })).toBeTruthy();
    forgetTheList();
    expect(screen.queryByRole("heading", { name: imported })).toBeNull();
    expect(screen.queryByRole("link", { name: /See your list/ })).toBeNull();
    expect(screen.getByText(/was forgotten/)).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Back to the list" }));
    fireEvent.click(screen.getByRole("link", { name: "Import" }));
    expect(screen.queryByRole("heading", { name: imported })).toBeNull();
    sendList();
    expect(screen.getByRole("heading", { name: imported })).toBeTruthy();
  });

  it("Rd1: the list forgotten in another tab clears the import summary", () => {
    const store = renderImport();
    sendList();
    expect(screen.getByRole("heading", { name: imported })).toBeTruthy();
    store.removeItem(LIBRARY_STORAGE_KEY);
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: LIBRARY_STORAGE_KEY }));
    });
    expect(screen.queryByRole("heading", { name: imported })).toBeNull();
  });

  it("Rd1: a refusal on screen is not cleared by forgetting the list", () => {
    const store = memoryStore();
    saveLibrary(store, libraryOf([storedVideo("aaaaaaaaaaa")], { lastImportedAt: T0 }));
    renderImport(store);
    sendList({ version: 1, videos: [] });
    forgetTheList();
    expect(screen.getByRole("heading", { name: "That list could not be read" })).toBeTruthy();
  });

  it("Rd5: an error or progress after an accepted import does not replace the summary, a new list does", () => {
    renderImport();
    sendList();
    send({ type: HANDOFF_MESSAGES.error, message: "Stopped on the YouTube tab. Nothing was imported." });
    send({ type: HANDOFF_MESSAGES.progress, loaded: 40, total: 131 });
    expect(screen.getByRole("heading", { name: imported })).toBeTruthy();
    expect(screen.queryByText(/Nothing was imported/)).toBeNull();
    expect(screen.queryByText(/Reading your list/)).toBeNull();
    sendList(payloadOf([{ id: "aaaaaaaaaaa" }, { id: "bbbbbbbbbbb" }, { id: "ddddddddddd" }, { id: "eeeeeeeeeee" }]));
    expect(screen.getByText(/2 videos added since your last import/)).toBeTruthy();
  });

  it("Rd6: an outcome that arrived earlier does not take focus when the Import page opens", () => {
    window.history.replaceState(null, "", "/");
    renderImport();
    sendList();
    fireEvent.click(screen.getByRole("link", { name: "Import" }));
    const summary = screen.getByRole("heading", { name: imported }).closest("section");
    expect(summary).toBeTruthy();
    expect(document.activeElement).not.toBe(summary);
  });

  it("Rd6: an outcome that arrives while the Import page shows takes focus", () => {
    renderImport();
    sendList();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: imported }).closest("section"));
  });
});
