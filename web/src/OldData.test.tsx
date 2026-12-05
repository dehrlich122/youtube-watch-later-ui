// The block on the Import page that offers what the browser-only version left behind (its list and import log) as a
// download and then removes it. Through `App` at #import, signed in to a scripted Worker or signed out.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { refusingStore, type WorkerStep, worker } from "./lib/importTestBuilders";
import { OLD_LIST_KEY, OLD_LOG_KEY } from "./lib/oldData";
import { saveSession } from "./lib/session";
import { type KeyValueStore, memoryStore } from "./lib/storage";

const OLD_LIST = '{ "schema": 1,  "library": {"videos": []} }\n';
const OLD_LOG = '{"version":1,"entries":[]}  ';
const NO_LIST: WorkerStep = { body: { awaitingEnrichment: 0 } };
const TODAY = () => new Date().toISOString().slice(0, 10);

beforeEach(() => window.history.replaceState(null, "", "/#import"));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function renderImport(options: { list?: string; log?: string; signedOut?: boolean; store?: KeyValueStore } = {}) {
  const store = options.store ?? memoryStore();
  if (!options.signedOut) saveSession(store, { sessionToken: "tok-1", expiresAt: "2999-01-01T00:00:00.000Z", email: "someone@example.com" });
  if (options.list !== undefined) store.setItem(OLD_LIST_KEY, options.list);
  if (options.log !== undefined) store.setItem(OLD_LOG_KEY, options.log);
  store.setItem("wlo.copy", "the copy");
  const server = worker({ "GET /library": [NO_LIST] });
  render(<App store={store} workerUrl="https://worker.example.com" googleClientId="client.example.com" fetchFn={server.fake} bookmarkletLink="javascript:void(0)" loadGoogle={() => new Promise(() => undefined)} />);
  await waitFor(() => expect(screen.queryByText("Loading your list…")).toBeNull());
  return store;
}

/** Follows a download click: the file's name and its text. */
function watchDownloads() {
  const saved: { name: string; type: string; text: Promise<string> }[] = [];
  let made: Blob | undefined;
  URL.createObjectURL = vi.fn((blob: Blob) => {
    made = blob;
    return "blob:fake";
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    const blob = made as Blob;
    saved.push({ name: this.download, type: blob.type, text: blob.text() });
  });
  return saved;
}

const heading = () => screen.queryByRole("heading", { name: "From the earlier version" });

describe("the block for the earlier version's data", () => {
  it("is not there at all when neither key is stored, signed in or not", async () => {
    await renderImport();
    expect(heading()).toBeNull();
    expect(screen.queryByRole("button", { name: /old list|old import log|Remove them/ })).toBeNull();
    cleanup();
    await renderImport({ signedOut: true });
    expect(heading()).toBeNull();
  });

  it.each([
    ["signed in", false],
    ["signed out", true],
  ])("says what is held and offers both downloads, exactly as stored, %s", async (_name, signedOut) => {
    await renderImport({ list: OLD_LIST, log: OLD_LOG, signedOut });
    expect(heading()).toBeTruthy();
    expect(
      screen.getByText(
        "This browser still holds a list and import log from before sign-in. The app no longer uses them. You can save them to your computer, then remove them from this browser.",
      ),
    ).toBeTruthy();
    const saved = watchDownloads();
    fireEvent.click(screen.getByRole("button", { name: "Download the old list" }));
    fireEvent.click(screen.getByRole("button", { name: "Download the old import log" }));
    expect(saved.map((file) => file.name)).toEqual([`watch-later-old-list-${TODAY()}.json`, `watch-later-old-import-log-${TODAY()}.json`]);
    expect(saved.map((file) => file.type)).toEqual(["application/json", "application/json"]);
    expect(await Promise.all(saved.map((file) => file.text))).toEqual([OLD_LIST, OLD_LOG]);
  });

  it("offers only the list when only the list is there, and only the log when only the log is", async () => {
    await renderImport({ list: OLD_LIST });
    expect(screen.getByText(/This browser still holds a list from before sign-in\. The app no longer uses it\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download the old list" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Download the old import log" })).toBeNull();
    cleanup();
    await renderImport({ log: OLD_LOG });
    expect(screen.getByText(/This browser still holds an import log from before sign-in\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download the old import log" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Download the old list" })).toBeNull();
  });

  it("asks first: the question opens on Keep them, and Keep them returns focus and removes nothing", async () => {
    const store = await renderImport({ list: OLD_LIST, log: OLD_LOG });
    const ask = screen.getByRole("button", { name: "Remove them from this browser" });
    fireEvent.click(ask);
    expect(screen.getByText("Remove them from this browser?")).toBeTruthy();
    expect(screen.getByText(/Download them first if you want to keep them\./)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep them" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep them" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Remove them from this browser" }));
    expect(store.getItem(OLD_LIST_KEY)).toBe(OLD_LIST);
    expect(store.getItem(OLD_LOG_KEY)).toBe(OLD_LOG);
  });

  it("removes both keys on Yes, says so with focus, leaves the copy and the session, and is gone on the next visit", async () => {
    const store = await renderImport({ list: OLD_LIST, log: OLD_LOG });
    const session = store.getItem("wlo.session");
    const copy = store.getItem("wlo.copy");
    fireEvent.click(screen.getByRole("button", { name: "Remove them from this browser" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, remove them" }));
    expect(store.getItem(OLD_LIST_KEY)).toBeNull();
    expect(store.getItem(OLD_LOG_KEY)).toBeNull();
    expect(store.getItem("wlo.copy")).toBe(copy);
    expect(copy).not.toBeNull();
    expect(store.getItem("wlo.session")).toBe(session);
    const status = screen.getByText("The old list and import log were removed from this browser.");
    expect(status.getAttribute("role")).toBe("status");
    await waitFor(() => expect(document.activeElement).toBe(status));
    expect(screen.queryByRole("button", { name: /Download the old|Remove them|Yes, remove/ })).toBeNull();
    cleanup();
    await renderImport({ store });
    expect(heading()).toBeNull();
  });

  it("says so, with focus, when the browser will not remove them, and keeps the buttons", async () => {
    const refusing: KeyValueStore = { ...memoryStore(), removeItem: refusingStore.removeItem };
    await renderImport({ list: OLD_LIST, store: refusing });
    fireEvent.click(screen.getByRole("button", { name: "Remove them from this browser" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, remove them" }));
    const status = await screen.findByText(/would not let them be removed/);
    expect(status.getAttribute("role")).toBe("status");
    await waitFor(() => expect(document.activeElement).toBe(status));
    expect(screen.getByRole("button", { name: "Download the old list" })).toBeTruthy();
  });
});
