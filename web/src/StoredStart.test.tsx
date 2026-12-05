// What the list page opens on, signed in to a scripted Worker or signed out: the sample, "Loading your list…", the
// empty account, the account's list, the list when the Worker cannot be reached, and "Getting details".
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "./App";
import { copyOf, saveLibraryCopy } from "./lib/libraryCopy";
import { gate, libraryOf, storedVideo, type WorkerKey, type WorkerStep, worker } from "./lib/importTestBuilders";
import { saveSession } from "./lib/session";
import { OLD_LIST_KEY } from "./lib/oldData";
import { memoryStore } from "./lib/storage";

const EMAIL = "someone@example.com";
const LIST = libraryOf([storedVideo("aaaaaaaaaaa", { title: "My own talk", lengthSeconds: 600 }), storedVideo("bbbbbbbbbbb", { title: "Another talk", lengthSeconds: 900 })]);
const hasList = (awaitingEnrichment = 0): WorkerStep => ({ body: { library: LIST, awaitingEnrichment } });
const NO_LIST: WorkerStep = { body: { awaitingEnrichment: 0 } };

beforeEach(() => window.history.replaceState(null, "", "/"));

function startApp(script: Partial<Record<WorkerKey, WorkerStep[]>>, options: { signedOut?: boolean; copy?: boolean } = {}) {
  const store = memoryStore();
  if (!options.signedOut) saveSession(store, { sessionToken: "tok-1", expiresAt: "2999-01-01T00:00:00.000Z", email: EMAIL });
  if (options.copy) saveLibraryCopy(store, copyOf(EMAIL, LIST, 0));
  const server = worker(script);
  render(<App store={store} workerUrl="https://worker.example.com" googleClientId="client.example.com" fetchFn={server.fake} loadGoogle={() => new Promise(() => undefined)} />);
  return { store, server };
}

describe("signed out", () => {
  it("opens on the sample with its banner, and neither shows nor changes a list under the old key", () => {
    const store = memoryStore();
    store.setItem(OLD_LIST_KEY, JSON.stringify({ schema: 1, library: LIST }));
    const before = store.getItem(OLD_LIST_KEY);
    render(<App store={store} workerUrl="https://worker.example.com" googleClientId="client.example.com" fetchFn={worker({}).fake} loadGoogle={() => new Promise(() => undefined)} />);
    expect(screen.getByText("Sample data")).toBeTruthy();
    expect(screen.queryByText("My own talk")).toBeNull();
    expect(store.getItem(OLD_LIST_KEY)).toBe(before);
    expect(screen.getByRole("link", { name: "Import" })).toBeTruthy();
  });

  it("returns to the sample on signing out", async () => {
    startApp({ "GET /library": [hasList()] });
    expect(await screen.findByText("My own talk")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(screen.getByText("Sample data")).toBeTruthy();
    expect(screen.queryByText("My own talk")).toBeNull();
  });
});

describe("signed in", () => {
  it("says 'Loading your list…' while nothing is known, with no sample banner", async () => {
    const hold = gate();
    startApp({ "GET /library": [async () => (await hold.opened, { body: { library: LIST, awaitingEnrichment: 0 } })] });
    expect(screen.getByText("Loading your list…")).toBeTruthy();
    expect(screen.queryByText("Sample data")).toBeNull();
    hold.open();
    expect(await screen.findByText("My own talk")).toBeTruthy();
    expect(screen.queryByText("Loading your list…")).toBeNull();
  });

  it("says an account that never imported is empty, with a link to Import and no sample", async () => {
    startApp({ "GET /library": [NO_LIST] });
    expect(await screen.findByText("Your list is empty. Import your Watch Later list to see it here.")).toBeTruthy();
    expect(screen.queryByText("Sample data")).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "Import your Watch Later list" }));
    expect(window.location.hash).toBe("#import");
  });

  it("shows the account's list with no sample banner and cards that link to YouTube", async () => {
    startApp({ "GET /library": [hasList()] });
    expect(await screen.findByText("My own talk")).toBeTruthy();
    expect(screen.queryByText("Sample data")).toBeNull();
    expect(screen.getByRole("link", { name: /My own talk/ }).getAttribute("href")).toBe("https://www.youtube.com/watch?v=aaaaaaaaaaa");
  });
});

describe("the Worker cannot be reached", () => {
  it("shows the copy with the message, and 'Try again' asks the Worker again", async () => {
    const { server } = startApp({ "GET /library": ["network-error", hasList()] }, { copy: true });
    expect(screen.getByText("My own talk")).toBeTruthy();
    const notice = await screen.findByText(/Could not reach the server/);
    expect(notice.getAttribute("role")).toBe("status");
    expect(screen.getByText("My own talk")).toBeTruthy();
    expect(server.count("GET /library")).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(server.count("GET /library")).toBe(2));
    await waitFor(() => expect(screen.queryByText(/Could not reach the server/)).toBeNull());
    expect(screen.getByText("My own talk")).toBeTruthy();
  });

  it("with no copy shows only the message and a way to try again, not the sample", async () => {
    const { server } = startApp({ "GET /library": [{ status: 500, body: { code: "internal", message: "Something went wrong on the server." } }, NO_LIST] });
    expect(await screen.findByText(/Something went wrong on the server\./)).toBeTruthy();
    expect(screen.queryByText("Sample data")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(server.count("GET /library")).toBe(2));
    expect(await screen.findByText("Your list is empty. Import your Watch Later list to see it here.")).toBeTruthy();
  });
});

describe("getting details", () => {
  const pass = (handled: number, remaining: number): WorkerStep => ({ body: { handled, remaining, videos: [] } });

  it("shows the count on the list page and on the Import page, and nothing once it is done", async () => {
    const hold = gate();
    startApp({ "GET /library": [hasList(3000)], "POST /enrich": [pass(1250, 1750), async () => (await hold.opened, { body: { handled: 1750, remaining: 0, videos: [] } })] });
    expect(await screen.findByText("Getting details: 1,250 of 3,000")).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Import" }));
    expect(screen.getByText("Getting details: 1,250 of 3,000")).toBeTruthy();
    hold.open();
    await waitFor(() => expect(screen.queryByText(/Getting details/)).toBeNull());
  });

  it("shows nothing when idle: the line is there, empty", async () => {
    startApp({ "GET /library": [hasList()] });
    await screen.findByText("My own talk");
    expect(screen.queryByText(/Getting details/)).toBeNull();
    const line = document.querySelector(".sync-line");
    expect(line?.getAttribute("aria-live")).toBe("polite");
    expect(line?.textContent).toBe("");
  });

  it("shows the failure with 'Try again', which starts it again", async () => {
    const { server } = startApp({
      "GET /library": [hasList(2)],
      "POST /enrich": [{ status: 500, body: { code: "internal", message: "Something went wrong on the server." } }, pass(2, 0)],
    });
    expect(await screen.findByText(/Something went wrong on the server\./)).toBeTruthy();
    expect(server.count("POST /enrich")).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(server.count("POST /enrich")).toBe(2));
    await waitFor(() => expect(screen.queryByText(/Something went wrong on the server/)).toBeNull());
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
});
