// "Watched" and "Hide" on each card of the signed-in list, and the "Undo" line, through App against the fake Worker.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "./App";
import { gate, libraryOf, storedVideo, type WorkerAnswer, type WorkerKey, type WorkerStep, worker } from "./lib/importTestBuilders";
import { saveSession } from "./lib/session";
import { memoryStore } from "./lib/storage";

const EMAIL = "someone@example.com";
const A = storedVideo("aaaaaaaaaaa", { title: "My own talk", lengthSeconds: 600 });
const B = storedVideo("bbbbbbbbbbb", { title: "Another talk", lengthSeconds: 900 });
const LIST: WorkerAnswer = { body: { library: libraryOf([A, B]), awaitingEnrichment: 0 } };
const saved = (video: object): { body: unknown } => ({ body: video });
const refused: WorkerStep = { status: 500, body: { code: "internal", message: "Something went wrong on the server." } };

beforeEach(() => window.history.replaceState(null, "", "/"));

/** The "Show watched" and "Show hidden" boxes sit in the filters panel: open it, unless it already is open. */
function openFilters() {
  if (document.querySelector("dialog[open]") === null) fireEvent.click(screen.getByRole("button", { name: /^Filters/ }));
}

function startApp(script: Partial<Record<WorkerKey, WorkerStep[]>>, options: { signedOut?: boolean; listWaitsFor?: Promise<void> } = {}) {
  const store = memoryStore();
  if (!options.signedOut) saveSession(store, { sessionToken: "tok-1", expiresAt: "2999-01-01T00:00:00.000Z", email: EMAIL });
  const { listWaitsFor } = options;
  const list: WorkerStep = listWaitsFor
    ? async () => {
        await listWaitsFor;
        return LIST;
      }
    : LIST;
  const server = worker({ "GET /library": [list], ...script });
  render(<App store={store} workerUrl="https://worker.example.com" googleClientId="client.example.com" fetchFn={server.fake} loadGoogle={() => new Promise(() => undefined)} />);
  return server;
}

const totals = () => document.querySelector(".header__totals")?.textContent ?? "";
// The mark line is the one `.sync-line` that is neither the details line nor the labelling line (`data-line` marks those two).
const markLine = () => document.querySelector(".sync-line:not([data-line])") as HTMLElement;
const patches = (server: ReturnType<typeof worker>) => server.calls.filter((call) => call.key.startsWith("PATCH"));

/**
 * Presses a card's button in the same instant the list is drawn: from an observer, which runs right after React's
 * commit and before its passive effects, so the page's first effects run after the press. The opening `GET /library`
 * is held until then. (A person cannot be that quick, but a loaded machine and a test's `findBy` can.)
 */
async function pressAsListAppears(hold: ReturnType<typeof gate>, name: string, init: { detail?: number }) {
  const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const wasActing = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = false;
  try {
    const pressed = new Promise<void>((resolve) => {
      const watch = new MutationObserver(() => {
        const button = screen.queryByRole("button", { name });
        if (!button) return;
        watch.disconnect();
        fireEvent.click(button, init);
        resolve();
      });
      watch.observe(document.body, { childList: true, subtree: true });
    });
    hold.open();
    await pressed;
  } finally {
    environment.IS_REACT_ACT_ENVIRONMENT = wasActing;
  }
}

describe("the buttons", () => {
  it("each card has 'Watched' and 'Hide' after its link, named by the video, in tab order", async () => {
    startApp({});
    const watched = await screen.findByRole("button", { name: "Mark watched: My own talk" });
    const hide = screen.getByRole("button", { name: "Hide: My own talk" });
    const link = screen.getByRole("link", { name: /My own talk/ });
    expect(watched.textContent).toBe("Watched");
    expect(hide.textContent).toBe("Hide");
    expect(link.contains(watched)).toBe(false);
    expect(link.compareDocumentPosition(watched) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(watched.compareDocumentPosition(hide) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^Mark watched: / })).toHaveLength(2);
  });

  it("the sample and a signed-out app have none", () => {
    startApp({}, { signedOut: true });
    expect(screen.getByText("Sample data")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^(Mark watched|Hide|Unhide|Mark not watched): / })).toBeNull();
  });

  it("a click on a button does not follow the card's link", async () => {
    startApp({ "PATCH /video/aaaaaaaaaaa": [saved({ ...A, watched: true })] });
    const link = (await screen.findByRole("link", { name: /My own talk/ })) as HTMLAnchorElement;
    let reachedLink = false;
    link.addEventListener("click", () => {
      reachedLink = true;
    });
    fireEvent.click(await screen.findByRole("button", { name: "Mark watched: My own talk" }));
    expect(reachedLink).toBe(false);
  });
});

describe("marking", () => {
  it("'Watched' sends { watched: true }, the card leaves at once and the count falls", async () => {
    const server = startApp({ "PATCH /video/aaaaaaaaaaa": [saved({ ...A, watched: true })] });
    await screen.findByText("My own talk");
    expect(totals()).toMatch(/^2 videos/);
    fireEvent.click(screen.getByRole("button", { name: "Mark watched: My own talk" }));
    expect(screen.queryByText("My own talk", { selector: "h3" })).toBeNull();
    expect(totals()).toMatch(/^1 video/);
    await waitFor(() => expect(patches(server)).toHaveLength(1));
    expect(patches(server)[0]).toMatchObject({ key: "PATCH /video/aaaaaaaaaaa", body: { watched: true }, auth: "Bearer tok-1" });
    expect(markLine().textContent).toBe("Marked watched: My own talk. Undo");
    expect(markLine().getAttribute("aria-live")).toBe("polite");
  });

  it("'Hide' sends { hidden: true }", async () => {
    const server = startApp({ "PATCH /video/bbbbbbbbbbb": [saved({ ...B, hidden: true })] });
    fireEvent.click(await screen.findByRole("button", { name: "Hide: Another talk" }));
    expect(screen.queryByText("Another talk", { selector: "h3" })).toBeNull();
    await waitFor(() => expect(patches(server)).toHaveLength(1));
    expect(patches(server)[0]).toMatchObject({ key: "PATCH /video/bbbbbbbbbbb", body: { hidden: true } });
    expect(markLine().textContent).toContain("Hidden: Another talk.");
  });

  it("with 'Show watched' ticked a watched card stays, says Watched, and 'Not watched' sends { watched: false }", async () => {
    const server = startApp({ "PATCH /video/aaaaaaaaaaa": [saved({ ...A, watched: true }), saved(A)] });
    fireEvent.click(await screen.findByRole("button", { name: "Mark watched: My own talk" }));
    openFilters();
    fireEvent.click(screen.getByLabelText("Show watched"));
    expect(screen.getByText("Watched", { selector: ".card__watched" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mark not watched: My own talk" }));
    await waitFor(() => expect(patches(server)).toHaveLength(2));
    expect(patches(server)[1].body).toEqual({ watched: false });
    expect(markLine().textContent).toContain("Marked not watched: My own talk.");
  });

  it("with 'Show hidden' ticked a hidden card is marked Hidden and subdued, and 'Unhide' sends { hidden: false }", async () => {
    const server = startApp({ "PATCH /video/aaaaaaaaaaa": [saved({ ...A, hidden: true }), saved(A)] });
    fireEvent.click(await screen.findByRole("button", { name: "Hide: My own talk" }));
    openFilters();
    fireEvent.click(screen.getByLabelText("Show hidden"));
    expect(screen.getByText("Hidden", { selector: ".card__watched" })).toBeTruthy();
    expect(document.querySelector(".card--hidden")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Unhide: My own talk" }));
    await waitFor(() => expect(patches(server)).toHaveLength(2));
    expect(patches(server)[1].body).toEqual({ hidden: false });
    expect(markLine().textContent).toContain("Shown again: My own talk.");
  });
});

describe("the line", () => {
  it("is there and empty before anything is said", async () => {
    startApp({});
    await screen.findByText("My own talk");
    expect(markLine().getAttribute("aria-live")).toBe("polite");
    expect(markLine().textContent).toBe("");
  });

  it("'Undo' sends the opposite patch, brings the card back and clears the line", async () => {
    const server = startApp({ "PATCH /video/aaaaaaaaaaa": [saved({ ...A, watched: true }), saved(A)] });
    fireEvent.click(await screen.findByRole("button", { name: "Mark watched: My own talk" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByText("My own talk", { selector: "h3" })).toBeTruthy();
    expect(markLine().textContent).toBe("");
    await waitFor(() => expect(patches(server)).toHaveLength(2));
    expect(patches(server)[1].body).toEqual({ watched: false });
  });

  it("only the latest mark has a line", async () => {
    startApp({ "PATCH /video/aaaaaaaaaaa": [saved({ ...A, watched: true })], "PATCH /video/bbbbbbbbbbb": [saved({ ...B, hidden: true })] });
    fireEvent.click(await screen.findByRole("button", { name: "Mark watched: My own talk" }));
    fireEvent.click(screen.getByRole("button", { name: "Hide: Another talk" }));
    expect(markLine().textContent).toBe("Hidden: Another talk. Undo");
  });

  it("a refused change shows the message with no Undo, and the card is back", async () => {
    startApp({ "PATCH /video/aaaaaaaaaaa": [refused] });
    fireEvent.click(await screen.findByRole("button", { name: "Mark watched: My own talk" }));
    await waitFor(() => expect(markLine().textContent).toContain("That change was not saved. Something went wrong on the server."));
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(screen.getByText("My own talk", { selector: "h3" })).toBeTruthy();
  });

  it("a press the instant the list appears is not wiped when the page's effects run", async () => {
    const hold = gate();
    const server = startApp({ "PATCH /video/aaaaaaaaaaa": [refused] }, { listWaitsFor: hold.opened });
    await pressAsListAppears(hold, "Mark watched: My own talk", {});
    await waitFor(() => expect(markLine().textContent).toContain("That change was not saved. Something went wrong on the server."));
    expect(patches(server)).toHaveLength(1);
    expect(screen.getByText("My own talk", { selector: "h3" })).toBeTruthy();
  });

  it("signing out clears it", async () => {
    const hold = gate();
    startApp({ "PATCH /video/aaaaaaaaaaa": [async () => (await hold.opened, saved({ ...A, watched: true }))] });
    fireEvent.click(await screen.findByRole("button", { name: "Mark watched: My own talk" }));
    expect(markLine().textContent).toContain("Marked watched");
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(markLine().textContent).toBe("");
    hold.open();
  });
});

describe("focus", () => {
  it("a keyboard press the instant the list appears still moves it to 'Undo'", async () => {
    const hold = gate();
    startApp({ "PATCH /video/aaaaaaaaaaa": [saved({ ...A, watched: true })] }, { listWaitsFor: hold.opened });
    await pressAsListAppears(hold, "Mark watched: My own talk", { detail: 0 });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Undo" })));
  });

  it("after a keyboard press moves to 'Undo'; after a pointer click it stays put", async () => {
    startApp({ "PATCH /video/aaaaaaaaaaa": [saved({ ...A, watched: true })], "PATCH /video/bbbbbbbbbbb": [saved({ ...B, hidden: true })] });
    fireEvent.click(await screen.findByRole("button", { name: "Mark watched: My own talk" }), { detail: 0 });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Undo" })));
    (document.activeElement as HTMLElement).blur();
    fireEvent.click(screen.getByRole("button", { name: "Hide: Another talk" }), { detail: 1 });
    expect(document.activeElement).not.toBe(screen.getByRole("button", { name: "Undo" }));
  });
});
