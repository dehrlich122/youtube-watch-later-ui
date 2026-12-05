// The Import page through `App`, signed in to a scripted Worker (see importTestBuilders), with a fake opener.
// Every video here is invented.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { HANDOFF_MESSAGES, YOUTUBE_ORIGIN } from "shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { gate, libraryOf, payloadOf, storedVideo, T0, type WorkerKey, type WorkerStep, worker } from "./lib/importTestBuilders";
import { saveSession } from "./lib/session";
import { type KeyValueStore, memoryStore } from "./lib/storage";

const BASE = "https://worker.example.com";
const EMAIL = "someone@example.com";
const LINK = "javascript:void(0)/*bookmarklet*/";
const FIRST = payloadOf([
  { id: "aaaaaaaaaaa", title: "Zeta talk", channelName: "Chan One", lengthSeconds: 600 },
  { id: "bbbbbbbbbbb", title: "Mid talk", lengthSeconds: 1500 },
  { id: "ccccccccccc", title: "Gone video", unavailable: true },
]);
const FIRST_LIBRARY = libraryOf([
  storedVideo("aaaaaaaaaaa", { title: "Zeta talk", channelName: "Chan One", lengthSeconds: 600 }),
  storedVideo("bbbbbbbbbbb", { title: "Mid talk", lengthSeconds: 1500 }),
  storedVideo("ccccccccccc", { title: "Gone video", unavailable: true }),
]);
const FIRST_SUMMARY = { found: 3, added: 3, removed: 0, updated: 0, unavailable: 1 };
const importedAnswer = (library = FIRST_LIBRARY, summary = FIRST_SUMMARY, first = true): { body: unknown } => ({ body: { library, summary, first, awaitingEnrichment: 0 } });
const NO_LIST: WorkerStep = { body: { awaitingEnrichment: 0 } };
const hasList = (library = FIRST_LIBRARY): WorkerStep => ({ body: { library, awaitingEnrichment: 0 } });
const RECEIVED_OK = { type: HANDOFF_MESSAGES.received, accepted: true, reasons: [] };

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

function signedInStore(): KeyValueStore {
  const store = memoryStore();
  saveSession(store, { sessionToken: "tok-1", expiresAt: "2999-01-01T00:00:00.000Z", email: EMAIL });
  return store;
}

interface Options {
  /** What the Worker answers; the list route says the account has never imported unless told otherwise. */
  script?: Partial<Record<WorkerKey, WorkerStep[]>>;
  link?: string;
  signedOut?: boolean;
}

/** Renders the app against a scripted Worker and waits until the account's list is known (the page is no longer loading). */
async function renderImport({ script = {}, link = LINK, signedOut = false }: Options = {}) {
  const store = signedOut ? memoryStore() : signedInStore();
  const server = worker({ "GET /library": [NO_LIST], ...script });
  render(<App store={store} workerUrl={BASE} googleClientId="client.example.com" fetchFn={server.fake} bookmarkletLink={link} loadGoogle={() => new Promise(() => undefined)} />);
  await waitFor(() => expect(screen.queryByText("Loading your list…")).toBeNull());
  return { store, server };
}

/** Delivers a message to the page as the browser would: from an origin, with a source window to reply to. */
async function send(data: unknown, origin = YOUTUBE_ORIGIN) {
  const source = { postMessage: vi.fn() };
  const event = new MessageEvent("message", { data, origin });
  Object.defineProperty(event, "source", { value: source });
  await act(async () => {
    window.dispatchEvent(event);
  });
  return source;
}

const sendList = (payload: unknown = FIRST) => send({ type: HANDOFF_MESSAGES.list, payload });
const paste = (text: string) => {
  fireEvent.change(screen.getByLabelText("Copied list"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Import pasted list" }));
};
const imported = () => screen.findByRole("heading", { name: "Your list is imported" });
const reply = (source: { postMessage: ReturnType<typeof vi.fn> }) => waitFor(() => expect(source.postMessage).toHaveBeenCalledTimes(1));

describe("the Import page", () => {
  it("opens from #import with the instructions, the link to drag and a way back", async () => {
    await renderImport();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Import");
    const link = screen.getByRole("link", { name: "Import Watch Later" });
    expect(link.getAttribute("href")).toBe(LINK);
    expect(document.querySelectorAll("ol li")).toHaveLength(4);
    expect(screen.getByRole("link", { name: "Back to the list" })).toBeTruthy();
  });

  it("says the list is kept with the account", async () => {
    await renderImport();
    expect(screen.getByText(/Your list is kept with your account, so it is there on your other devices\./)).toBeTruthy();
  });

  it("does nothing harmful when the link is clicked on the app's own page", async () => {
    await renderImport();
    expect(fireEvent.click(screen.getByRole("link", { name: "Import Watch Later" }))).toBe(false);
  });

  it("says the link is not available when the build has none", async () => {
    await renderImport({ link: "" });
    expect(screen.queryByRole("link", { name: "Import Watch Later" })).toBeNull();
    expect(screen.getByText("The bookmark link is not available in this build.")).toBeTruthy();
  });

  it("goes to the list and back from the header, keeping the query", async () => {
    window.history.replaceState(null, "", "/?q=zeta#import");
    await renderImport({ script: { "GET /library": [hasList()] } });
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

describe("signed out", () => {
  it("says importing needs sign-in, links to the list page, and still shows the instructions", async () => {
    await renderImport({ signedOut: true });
    expect(screen.getByText(/Importing needs sign-in\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Import Watch Later" })).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Sign in on the list page" }));
    expect(window.location.hash).toBe("");
  });

  it("does not say it when signed in", async () => {
    await renderImport();
    expect(screen.queryByText(/Importing needs sign-in/)).toBeNull();
  });

  it("answers a list that arrives with 'Sign in to import', a way to the list page and a no to the bookmarklet, sending nothing", async () => {
    const { server } = await renderImport({ signedOut: true });
    const source = await sendList();
    expect(await screen.findByRole("heading", { name: "Sign in to import" })).toBeTruthy();
    expect(screen.getByText("Sign in with Google on the list page, then run the bookmark again.")).toBeTruthy();
    await reply(source);
    expect(source.postMessage.mock.calls[0]?.[0]).toMatchObject({ accepted: false });
    expect(server.count("POST /import")).toBe(0);
    fireEvent.click(screen.getByRole("link", { name: "Go to the list page" }));
    expect(window.location.hash).toBe("");
  });
});

describe("receiving by tab", () => {
  it("posts ready to the opener with YouTube's origin as the target", async () => {
    await renderImport();
    expect(opener?.postMessage).toHaveBeenCalledWith({ type: HANDOFF_MESSAGES.ready }, YOUTUBE_ORIGIN);
  });

  it("posts nothing without an opener, and still shows the instructions", async () => {
    Object.defineProperty(window, "opener", { value: null, configurable: true, writable: true });
    await renderImport();
    expect(opener?.postMessage).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Import Watch Later" })).toBeTruthy();
  });

  it("shows progress with and without a total", async () => {
    await renderImport();
    await send({ type: HANDOFF_MESSAGES.progress, loaded: 300, total: 1204 });
    expect(screen.getByText("Reading your list: 300 of 1,204")).toBeTruthy();
    await send({ type: HANDOFF_MESSAGES.progress, loaded: 450 });
    expect(screen.getByText("Reading your list: 450")).toBeTruthy();
    expect(screen.getByText("Reading your list: 450").getAttribute("aria-live")).toBe("polite");
  });

  it("shows the bookmarklet's error message and moves focus to it", async () => {
    await renderImport();
    await send({ type: HANDOFF_MESSAGES.error, message: "This is not the Watch Later page." });
    const box = screen.getByText("This is not the Watch Later page.").closest("section");
    expect(box).toBeTruthy();
    expect(document.activeElement).toBe(box);
  });

  it("says 'Saving your list…' until the Worker answers, then shows the summary with focus, replies, and shows the list", async () => {
    const hold = gate();
    const { server } = await renderImport({ script: { "POST /import": [async () => (await hold.opened, importedAnswer())] } });
    const source = await sendList();
    expect(screen.getByText("Saving your list…")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Your list is imported" })).toBeNull();
    expect(source.postMessage).not.toHaveBeenCalled();
    expect(server.calls.find((call) => call.key === "POST /import")?.body).toEqual({ payload: FIRST, via: "tab" });

    await act(async () => hold.open());
    const heading = await imported();
    const summary = heading.closest("section") as HTMLElement;
    expect(document.activeElement).toBe(summary);
    expect(screen.queryByText("Saving your list…")).toBeNull();
    expect(within(summary).getByText("Read 3 videos on Watch Later. Your list is ready.")).toBeTruthy();
    expect(within(summary).getByText("1 video is private or deleted, so it is not shown.")).toBeTruthy();
    await reply(source);
    expect(source.postMessage).toHaveBeenCalledWith(RECEIVED_OK, YOUTUBE_ORIGIN);
    expect(screen.getByText(/holds 2 videos/)).toBeTruthy();

    fireEvent.click(screen.getByRole("link", { name: /See your list/ }));
    expect(screen.getByText("Zeta talk")).toBeTruthy();
    expect(screen.queryByText("Sample data")).toBeNull();
  });

  it("refuses a list the checker refuses: nothing sent to the Worker, reasons shown, reply says no", async () => {
    const { server } = await renderImport();
    const source = await sendList({ version: 1, videos: [] });
    expect(await screen.findByRole("heading", { name: "That list could not be read" })).toBeTruthy();
    await reply(source);
    const [message, target] = source.postMessage.mock.calls[0] as [{ accepted: boolean; reasons: string[] }, string];
    expect(message.accepted).toBe(false);
    expect(message.reasons.length).toBeGreaterThan(0);
    expect(target).toBe(YOUTUBE_ORIGIN);
    expect(server.count("POST /import")).toBe(0);
    expect(screen.getByText(message.reasons[0] as string)).toBeTruthy();
  });

  it("shows only the first few reasons and counts the rest", async () => {
    await renderImport();
    await sendList(payloadOf([{ id: "bad" }, { id: "also-bad" }, { id: "worse" }], { exportedAt: "x", pagePath: "y", scrapeMs: -1 }));
    expect(await screen.findByText(/^And \d+ more\.$/)).toBeTruthy();
  });

  it("ignores a message from another origin or of another shape, with no reply and no request", async () => {
    const { server } = await renderImport();
    const source = await send({ type: HANDOFF_MESSAGES.list, payload: FIRST }, "https://www.youtube.com.evil.example");
    await send({ type: "other" });
    await send("wlo:list");
    expect(source.postMessage).not.toHaveBeenCalled();
    expect(server.count("POST /import")).toBe(0);
    expect(screen.queryByRole("heading", { name: "Your list is imported" })).toBeNull();
  });

  it("says the list was not saved, and replies no, when the Worker fails or cannot be reached", async () => {
    const { server } = await renderImport({
      script: { "POST /import": [{ status: 500, body: { code: "internal", message: "Something went wrong on the server." } }, "network-error"] },
    });
    const source = await sendList();
    expect(await screen.findByRole("heading", { name: "Your list was not saved" })).toBeTruthy();
    expect(screen.getByText("Something went wrong on the server.")).toBeTruthy();
    await reply(source);
    expect(source.postMessage.mock.calls[0]?.[0]).toMatchObject({ accepted: false, reasons: ["Something went wrong on the server."] });

    const again = await sendList();
    await waitFor(() => expect(server.count("POST /import")).toBe(2));
    expect(await screen.findByText("Could not reach the server. Check your connection and try again.")).toBeTruthy();
    await reply(again);
    expect(again.postMessage.mock.calls[0]?.[0]).toMatchObject({ accepted: false });
    expect(screen.getByRole("heading", { name: "Your list was not saved" })).toBeTruthy();
  });

  it("words a list the Worker refuses as one that could not be read", async () => {
    await renderImport({ script: { "POST /import": [{ status: 400, body: { code: "invalid-request", message: "Refused.", reasons: ["videos: too many"] } }] } });
    const source = await sendList();
    expect(await screen.findByRole("heading", { name: "That list could not be read" })).toBeTruthy();
    expect(screen.getByText("videos: too many")).toBeTruthy();
    await reply(source);
    expect(source.postMessage.mock.calls[0]?.[0]).toMatchObject({ accepted: false });
  });

  it("words a second import by what changed", async () => {
    const before = libraryOf([storedVideo("aaaaaaaaaaa", { position: 1 }), storedVideo("zzzzzzzzzzz", { position: 2 })]);
    const after = libraryOf([storedVideo("aaaaaaaaaaa"), storedVideo("bbbbbbbbbbb")]);
    await renderImport({
      script: {
        "GET /library": [hasList(before)],
        "POST /import": [importedAnswer(after, { found: 2, added: 1, removed: 1, updated: 0, unavailable: 0 }, false)],
      },
    });
    await sendList(payloadOf([{ id: "aaaaaaaaaaa" }, { id: "bbbbbbbbbbb" }]));
    expect(await screen.findByText("1 video added since your last import.")).toBeTruthy();
    expect(screen.getByText("1 video no longer on Watch Later, so it was taken off your list.")).toBeTruthy();
    expect(screen.queryByText(/0 removed/)).toBeNull();
  });
});

describe("the paste box", () => {
  it("imports pasted text the same way, as paste", async () => {
    const { server } = await renderImport({ script: { "POST /import": [importedAnswer()] } });
    paste(JSON.stringify(FIRST));
    expect(await imported()).toBeTruthy();
    expect(server.calls.find((call) => call.key === "POST /import")?.body).toEqual({ payload: FIRST, via: "paste" });
  });

  it("says plainly that text which is not JSON is not a list", async () => {
    const { server } = await renderImport();
    paste("not a list");
    expect(await screen.findByText(/not a list from the bookmarklet/)).toBeTruthy();
    expect(server.count("POST /import")).toBe(0);
  });

  it("refuses JSON of the wrong shape", async () => {
    await renderImport();
    paste("{}");
    expect(await screen.findByRole("heading", { name: "That list could not be read" })).toBeTruthy();
  });
});

describe("the stored block", () => {
  it("shows when the list was imported and how many videos it holds", async () => {
    await renderImport({ script: { "GET /library": [hasList(libraryOf([storedVideo("aaaaaaaaaaa", { title: "Kept talk" })], { lastImportedAt: T0 }))] } });
    expect(screen.getByText(/Your list was last imported/)).toBeTruthy();
    expect(screen.getByText(/It holds 1 video\./)).toBeTruthy();
  });

  it("says no list has been imported for an account that has none", async () => {
    await renderImport();
    expect(screen.getByRole("heading", { name: "Your list" })).toBeTruthy();
    expect(screen.getByText("No list has been imported yet.")).toBeTruthy();
  });

  it("says to sign in, and offers no log, when signed out", async () => {
    await renderImport({ signedOut: true });
    expect(screen.getByText("Sign in to see your list.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Download import log" })).toBeNull();
  });

  it("downloads the Worker's log as a JSON file named for the day", async () => {
    const log = { version: 1, entries: [] };
    const { server } = await renderImport({ script: { "GET /log": [{ body: log }] } });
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
    expect(screen.getByText("The file is saved to your computer.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Download import log" }));
    await waitFor(() => expect(name).not.toBe(""));
    expect(name).toBe(`watch-later-import-log-${new Date().toISOString().slice(0, 10)}.json`);
    expect(blob?.type).toBe("application/json");
    expect(JSON.parse(await (blob as Blob).text())).toEqual(log);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:fake");
    expect(server.count("GET /log")).toBe(1);
  });

  it("shows the message in the status paragraph, with focus, when the log cannot be fetched", async () => {
    await renderImport({ script: { "GET /log": [{ status: 500, body: { code: "internal", message: "Something went wrong on the server." } }] } });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    fireEvent.click(screen.getByRole("button", { name: "Download import log" }));
    const status = await screen.findByText("Something went wrong on the server.");
    expect(status).toBe(screen.getByRole("status"));
    expect(document.activeElement).toBe(status);
    expect(click).not.toHaveBeenCalled();
  });
});

describe("Rb3: the hand-off outlives the Import page", () => {
  beforeEach(() => window.history.replaceState(null, "", "/"));

  it("Rb3: a list that arrives while the list page shows is imported, shown at once, and summarised on the Import page", async () => {
    await renderImport({ script: { "POST /import": [importedAnswer()] } });
    expect(screen.getByText("Your list is empty. Import your Watch Later list to see it here.")).toBeTruthy();

    const source = await sendList();
    expect(await screen.findByText("Zeta talk")).toBeTruthy();
    expect(screen.queryByText("Sample data")).toBeNull();
    expect(document.querySelectorAll("article")).toHaveLength(2);
    await reply(source);
    expect(source.postMessage).toHaveBeenCalledWith(RECEIVED_OK, YOUTUBE_ORIGIN);

    fireEvent.click(screen.getByRole("link", { name: "Import" }));
    expect(screen.getByRole("heading", { name: "Your list is imported" })).toBeTruthy();
    expect(screen.getByText("Read 3 videos on Watch Later. Your list is ready.")).toBeTruthy();
  });

  it("Rb3: progress that arrives on the list page is there when the Import page opens", async () => {
    await renderImport();
    await send({ type: HANDOFF_MESSAGES.progress, loaded: 40, total: 131 });
    fireEvent.click(screen.getByRole("link", { name: "Import" }));
    expect(screen.getByText("Reading your list: 40 of 131")).toBeTruthy();
  });

  it("Rb3: ready is posted once when the app loads, not on each visit to the Import page", async () => {
    await renderImport();
    expect(opener?.postMessage).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("link", { name: "Import" }));
    fireEvent.click(screen.getByRole("link", { name: "Back to the list" }));
    fireEvent.click(screen.getByRole("link", { name: "Import" }));
    expect(opener?.postMessage).toHaveBeenCalledTimes(1);
  });

  it("Rb3: a list that is refused on the list page is reported on the Import page", async () => {
    await renderImport();
    const source = await sendList({ version: 1, videos: [] });
    await reply(source);
    expect(source.postMessage.mock.calls[0]?.[0]).toMatchObject({ accepted: false });
    fireEvent.click(screen.getByRole("link", { name: "Import" }));
    expect(screen.getByRole("heading", { name: "That list could not be read" })).toBeTruthy();
  });
});

describe("Rd: the status outlives the Import page", () => {
  it("Rd5: an error or progress after an accepted import does not replace the summary, a new list does", async () => {
    const second = libraryOf([storedVideo("aaaaaaaaaaa"), storedVideo("bbbbbbbbbbb"), storedVideo("ddddddddddd"), storedVideo("eeeeeeeeeee")]);
    await renderImport({ script: { "POST /import": [importedAnswer(), importedAnswer(second, { found: 4, added: 2, removed: 0, updated: 0, unavailable: 0 }, false)] } });
    await sendList();
    await imported();
    await send({ type: HANDOFF_MESSAGES.error, message: "Stopped on the YouTube tab. Nothing was imported." });
    await send({ type: HANDOFF_MESSAGES.progress, loaded: 40, total: 131 });
    expect(screen.getByRole("heading", { name: "Your list is imported" })).toBeTruthy();
    expect(screen.queryByText(/Nothing was imported/)).toBeNull();
    expect(screen.queryByText(/Reading your list/)).toBeNull();
    await sendList(payloadOf([{ id: "aaaaaaaaaaa" }, { id: "bbbbbbbbbbb" }, { id: "ddddddddddd" }, { id: "eeeeeeeeeee" }]));
    expect(await screen.findByText(/2 videos added since your last import/)).toBeTruthy();
  });

  it("Rd6: an outcome that arrived earlier does not take focus when the Import page opens", async () => {
    window.history.replaceState(null, "", "/");
    await renderImport({ script: { "POST /import": [importedAnswer()] } });
    await sendList();
    await screen.findByText("Zeta talk");
    fireEvent.click(screen.getByRole("link", { name: "Import" }));
    const summary = screen.getByRole("heading", { name: "Your list is imported" }).closest("section");
    expect(summary).toBeTruthy();
    expect(document.activeElement).not.toBe(summary);
  });

  it("Rd6: an outcome that arrives while the Import page shows takes focus", async () => {
    await renderImport({ script: { "POST /import": [importedAnswer()] } });
    await sendList();
    const heading = await imported();
    expect(document.activeElement).toBe(heading.closest("section"));
  });

  it("signing out clears the summary", async () => {
    await renderImport({ script: { "POST /import": [importedAnswer()] } });
    await sendList();
    await imported();
    fireEvent.click(screen.getByRole("link", { name: "Back to the list" }));
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    fireEvent.click(screen.getByRole("link", { name: "Import" }));
    expect(screen.queryByRole("heading", { name: "Your list is imported" })).toBeNull();
    expect(screen.getByText(/Importing needs sign-in\./)).toBeTruthy();
  });

  it("a refusal on screen is not cleared by signing out", async () => {
    await renderImport();
    await sendList({ version: 1, videos: [] });
    await screen.findByRole("heading", { name: "That list could not be read" });
    fireEvent.click(screen.getByRole("link", { name: "Back to the list" }));
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    fireEvent.click(screen.getByRole("link", { name: "Import" }));
    expect(screen.getByRole("heading", { name: "That list could not be read" })).toBeTruthy();
  });
});
