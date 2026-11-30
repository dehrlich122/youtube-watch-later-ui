import { type ExportPayload, validateExportPayload } from "shared";
import { describe, expect, it, vi } from "vitest";
import { type RunEnv, runBookmarklet } from "./run";
import { APP_ADDRESS, APP_ORIGIN, deliver, type FakeTab, fakeClock, fakeTab, hostWindow } from "./testHost";

const CONFIG = { appAddress: APP_ADDRESS, version: "1-test" };
const READY = { type: "wlo:ready" };

function setup(options: { blocked?: boolean; pageSize?: number; clipboard?: (text: string) => Promise<void> } = {}) {
  const tab = fakeTab();
  const host = hostWindow({ tab: options.blocked ? null : tab, pageSize: options.pageSize });
  const clock = fakeClock();
  if (options.clipboard) {
    Object.defineProperty(host.win.navigator, "clipboard", {
      value: { writeText: options.clipboard },
      configurable: true,
    });
  }
  const env: RunEnv = { ...clock, window: host.win, scrollToBottom: () => {} };
  const ready = (target: FakeTab = tab) => deliver(host.win, { data: READY, origin: APP_ORIGIN, source: target });
  const received = (accepted = true, target: FakeTab = tab) =>
    deliver(host.win, { data: { type: "wlo:received", accepted, reasons: [] }, origin: APP_ORIGIN, source: target });
  const boxText = () => host.document.querySelector("#wlo-bookmarklet-status > div")?.textContent ?? "";
  const button = (label: string) =>
    Array.from(host.document.querySelectorAll("#wlo-bookmarklet-status button")).find(
      (b) => b.textContent === label,
    ) as HTMLElement | undefined;
  const posted = () => tab.postMessage.mock.calls.map((call) => call[0] as { type: string; payload?: ExportPayload });
  return { tab, clock, env, ready, received, boxText, button, posted, ...host };
}

describe("runBookmarklet: the hand-off", () => {
  it("opens the app's import page in a new tab at once, before anything is awaited", () => {
    const s = setup();
    void runBookmarklet(CONFIG, s.env);
    expect(s.open).toHaveBeenCalledTimes(1);
    expect(s.open).toHaveBeenCalledWith(`${APP_ORIGIN}/watch-later/#import`, "_blank");
  });

  it("sends progress, then the list, to the app tab only, with the app's origin as target", async () => {
    const s = setup();
    const run = runBookmarklet(CONFIG, s.env);
    s.ready();
    await run;
    expect(s.posted().map((m) => m.type)).toEqual(["wlo:progress", "wlo:list"]);
    for (const call of s.tab.postMessage.mock.calls) expect(call[1]).toBe(APP_ORIGIN);
    const list = s.posted()[1]?.payload as ExportPayload;
    expect(list.videos).toHaveLength(12);
    expect(list.bookmarkletVersion).toBe("1-test");
    expect(validateExportPayload(JSON.parse(JSON.stringify(list))).ok).toBe(true);
    expect(s.posted()[0]).toEqual({ type: "wlo:progress", loaded: 12, total: 15 });
  });

  it("says the list was sent while it waits for the app to confirm", async () => {
    const s = setup();
    let waiting = "";
    s.clock.at(1_000, () => {
      waiting = s.boxText();
      s.received();
    });
    const run = runBookmarklet(CONFIG, s.env);
    s.ready();
    await run;
    expect(waiting).toContain("Sent 12 videos");
    expect(s.boxText()).toContain("Done. 12 videos sent");
    expect(s.button("Copy the list")).toBeUndefined();
  });

  it("waits for ready when the list is complete before it, then sends", async () => {
    const s = setup();
    s.clock.at(5_000, () => s.ready());
    s.clock.at(5_500, () => s.received());
    await runBookmarklet(CONFIG, s.env);
    // A tab that comes late is told the newest thing, the list, not the progress it missed.
    expect(s.posted().map((m) => m.type)).toEqual(["wlo:list"]);
    expect(s.clock.elapsed()).toBeGreaterThanOrEqual(5_000);
    expect(s.clock.elapsed()).toBeLessThan(6_000);
  });

  it("falls back to copy when ready has not come in 30 seconds, sending nothing to the tab", async () => {
    const s = setup();
    await runBookmarklet(CONFIG, s.env);
    expect(s.clock.elapsed()).toBeGreaterThanOrEqual(30_000);
    expect(s.tab.postMessage).not.toHaveBeenCalled();
    expect(s.boxText()).toContain("did not answer");
    expect(s.button("Copy the list")).toBeDefined();
  });

  it("does not take a ready from another origin or another window as the app's", async () => {
    const s = setup();
    s.clock.at(1_000, () => deliver(s.win, { data: READY, origin: "https://evil.example.test", source: s.tab }));
    s.clock.at(2_000, () => s.ready(fakeTab()));
    await runBookmarklet(CONFIG, s.env);
    expect(s.tab.postMessage).not.toHaveBeenCalled();
    expect(s.button("Copy the list")).toBeDefined();
  });

  it("shows done when the app accepts, and the app's reasons when it refuses", async () => {
    const s = setup();
    const run = runBookmarklet(CONFIG, s.env);
    s.ready();
    await run;
    deliver(s.win, { data: { type: "wlo:received", accepted: true, reasons: [] }, origin: APP_ORIGIN, source: s.tab });
    expect(s.boxText()).toContain("Done. 12 videos sent");
    deliver(s.win, {
      data: { type: "wlo:received", accepted: false, reasons: ["videos[3].id: not an 11-character video id"] },
      origin: APP_ORIGIN,
      source: s.tab,
    });
    expect(s.boxText()).toContain("did not accept");
    expect(s.boxText()).toContain("videos[3].id: not an 11-character video id");
  });

  it("scrolls a paged list to the end and sends every row", async () => {
    const s = setup({ pageSize: 5 });
    const win = s.win;
    const env: RunEnv = {
      now: () => Date.now(),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, 40))),
      window: win,
      scrollToBottom: () => win.dispatchEvent(new win.Event("scroll")),
    };
    s.tab.postMessage.mockImplementation((message: { type: string }) => {
      if (message.type === "wlo:list") queueMicrotask(() => s.received());
    });
    const run = runBookmarklet(CONFIG, env);
    s.ready();
    await run;
    const list = s.posted().find((m) => m.type === "wlo:list")?.payload;
    expect(list?.videos).toHaveLength(12);
    expect(list?.headerCount).toBe(15);
    expect(s.posted().filter((m) => m.type === "wlo:progress").length).toBeGreaterThanOrEqual(1);
  });

  it("sends an error and no list when loading stalls", async () => {
    const s = setup({ pageSize: 5 });
    const run = runBookmarklet(CONFIG, s.env);
    s.ready();
    await run;
    const types = s.posted().map((m) => m.type);
    expect(types).not.toContain("wlo:list");
    expect(types.at(-1)).toBe("wlo:error");
    expect((s.posted().at(-1) as { message?: string }).message).toContain("Nothing was sent");
    expect(s.boxText()).toContain("stopped loading");
    expect(s.button("Copy the list")).toBeUndefined();
  });
});

describe("runBookmarklet: the wrong page", () => {
  it("opens nothing and says to open Watch Later first", async () => {
    const s = setup();
    s.win.history.pushState({}, "", "/watch?v=fxtAAAAAA01");
    await runBookmarklet(CONFIG, s.env);
    expect(s.open).not.toHaveBeenCalled();
    expect(s.boxText()).toContain("Open your Watch Later list");
    expect(s.clock.elapsed()).toBe(0);
  });
});

describe("runBookmarklet: the copy fallback", () => {
  it("still scrapes when the tab could not be opened, then offers the button without copying yet", async () => {
    const writeText = vi.fn(async () => {});
    const s = setup({ blocked: true, clipboard: writeText });
    await runBookmarklet(CONFIG, s.env);
    expect(s.boxText()).toContain("pop-up blocker");
    expect(s.boxText()).toContain("12 videos");
    expect(s.button("Copy the list")).toBeDefined();
    expect(writeText).not.toHaveBeenCalled();
  });

  it("writes the JSON of the payload to the clipboard on click, and says what to do next", async () => {
    const writeText = vi.fn(async (_text: string) => {});
    const s = setup({ blocked: true, clipboard: writeText });
    await runBookmarklet(CONFIG, s.env);
    s.button("Copy the list")?.click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copied = JSON.parse(writeText.mock.calls[0]?.[0] as string);
    const check = validateExportPayload(copied);
    expect(check.ok).toBe(true);
    expect(check.ok && check.payload.videos).toHaveLength(12);
    await vi.waitFor(() => expect(s.boxText()).toContain("paste into its box"));
    expect(s.button("Copy the list")).toBeUndefined();
  });

  it("says so when the clipboard write is refused, and keeps the button for another try", async () => {
    const s = setup({ blocked: true, clipboard: () => Promise.reject(new Error("denied")) });
    await runBookmarklet(CONFIG, s.env);
    s.button("Copy the list")?.click();
    await vi.waitFor(() => expect(s.boxText()).toContain("did not allow copying"));
    expect(s.button("Copy the list")?.style.display).not.toBe("none");
  });
});

describe("runBookmarklet: the status box", () => {
  it("shows progress in the box while loading", async () => {
    const s = setup();
    const texts: string[] = [];
    s.clock.at(1, () => texts.push(s.boxText()));
    const run = runBookmarklet(CONFIG, s.env);
    texts.push(s.boxText());
    s.ready();
    await run;
    expect(texts[0]).toBe("Loading your list: 12 of 15");
  });

  it("closing the box stops the run: nothing more is posted and the listener is gone", async () => {
    const s = setup();
    const run = runBookmarklet(CONFIG, s.env);
    (s.document.querySelector('#wlo-bookmarklet-status button[aria-label="Close the Watch Later import box"]') as HTMLElement).click();
    await run;
    s.ready();
    expect(s.document.querySelectorAll("#wlo-bookmarklet-status")).toHaveLength(0);
    expect(s.tab.postMessage).not.toHaveBeenCalled();
  });

  it("a second run on the same page does not stack a second box or a second listener", async () => {
    const s = setup();
    const addListener = vi.spyOn(s.win, "addEventListener");
    const removeListener = vi.spyOn(s.win, "removeEventListener");
    const first = runBookmarklet(CONFIG, s.env);
    const second = runBookmarklet(CONFIG, s.env);
    expect(s.document.querySelectorAll("#wlo-bookmarklet-status")).toHaveLength(1);
    s.ready();
    await Promise.all([first, second]);
    expect(addListener.mock.calls.filter((c) => c[0] === "message")).toHaveLength(2);
    expect(removeListener.mock.calls.filter((c) => c[0] === "message")).toHaveLength(1);
    // The first run was stopped, so only the second sent a list.
    expect(s.posted().filter((m) => m.type === "wlo:list")).toHaveLength(1);
    expect(s.document.querySelectorAll("#wlo-bookmarklet-status")).toHaveLength(1);
  });
});

const CLOSE = '#wlo-bookmarklet-status button[aria-label="Close the Watch Later import box"]';
const STOPPED = "Stopped on the YouTube tab. Nothing was imported.";

describe("runBookmarklet: an app tab that comes back (Ra1)", () => {
  it("Ra1: a second ready, once the list is built and nothing has come back, gets the list again", async () => {
    const s = setup();
    s.clock.at(2_000, () => s.ready());
    s.clock.at(3_000, () => s.received());
    const run = runBookmarklet(CONFIG, s.env);
    s.ready();
    await run;
    expect(s.posted().map((m) => m.type)).toEqual(["wlo:progress", "wlo:list", "wlo:list"]);
    expect(s.boxText()).toContain("Done. 12 videos sent");
  });

  it("Ra1: a second ready before the list exists gets the latest progress", async () => {
    const s = setup();
    s.clock.at(100, () => s.ready());
    const run = runBookmarklet(CONFIG, s.env);
    s.ready();
    await run;
    expect(s.posted().map((m) => m.type)).toEqual(["wlo:progress", "wlo:progress", "wlo:list"]);
  });

  it("Ra1: a ready after received is answered with nothing", async () => {
    const s = setup();
    s.clock.at(1_000, () => s.received());
    s.clock.at(2_000, () => s.ready());
    const run = runBookmarklet(CONFIG, s.env);
    s.ready();
    await run;
    s.ready();
    expect(s.posted().map((m) => m.type)).toEqual(["wlo:progress", "wlo:list"]);
  });

  it("Ra1: stops waiting for received after 10 seconds, says the app did not confirm, and offers the copy", async () => {
    const s = setup();
    const run = runBookmarklet(CONFIG, s.env);
    s.ready();
    await run;
    expect(s.clock.elapsed()).toBeGreaterThanOrEqual(10_000);
    expect(s.clock.elapsed()).toBeLessThan(11_000);
    expect(s.posted().filter((m) => m.type === "wlo:list")).toHaveLength(1);
    expect(s.boxText()).toContain("did not confirm");
    expect(s.boxText()).toContain("12 videos");
    expect(s.button("Copy the list")).toBeDefined();
  });

  it("Ra1: stops waiting for received as soon as the app tab is closed", async () => {
    const s = setup();
    s.clock.at(1_000, () => {
      s.tab.closed = true;
    });
    const run = runBookmarklet(CONFIG, s.env);
    s.ready();
    await run;
    expect(s.clock.elapsed()).toBeLessThan(2_000);
    expect(s.boxText()).toContain("did not confirm");
    expect(s.button("Copy the list")).toBeDefined();
  });

  it("Ra1: a received that comes after the limit still ends the run as a success", async () => {
    const s = setup();
    const run = runBookmarklet(CONFIG, s.env);
    s.ready();
    await run;
    expect(s.button("Copy the list")).toBeDefined();
    s.received();
    expect(s.boxText()).toContain("Done. 12 videos sent");
    expect(s.button("Copy the list")).toBeUndefined();
  });

  it("Ra1: a ready that first comes after the box fell back to the copy gets the list, and received ends it", async () => {
    const s = setup();
    await runBookmarklet(CONFIG, s.env);
    expect(s.boxText()).toContain("did not answer");
    expect(s.tab.postMessage).not.toHaveBeenCalled();
    s.ready();
    expect(s.posted().map((m) => m.type)).toEqual(["wlo:list"]);
    expect(s.button("Copy the list")).toBeDefined();
    s.received();
    expect(s.boxText()).toContain("Done. 12 videos sent");
    expect(s.button("Copy the list")).toBeUndefined();
  });

  it("Ra1: a refusal after the fallback shows the app's reasons", async () => {
    const s = setup();
    await runBookmarklet(CONFIG, s.env);
    s.ready();
    s.received(false);
    expect(s.boxText()).toContain("did not accept");
  });
});

describe("runBookmarklet: closing the box tells the app tab (Ra2)", () => {
  const close = (s: ReturnType<typeof setup>) => (s.document.querySelector(CLOSE) as HTMLElement).click();

  it("Ra2: closing the box after ready posts one error saying nothing was imported", async () => {
    const s = setup();
    const run = runBookmarklet(CONFIG, s.env);
    s.ready();
    close(s);
    await run;
    const errors = s.posted().filter((m) => m.type === "wlo:error");
    expect(errors).toEqual([{ type: "wlo:error", message: STOPPED }]);
    expect(s.tab.postMessage.mock.calls.at(-1)?.[1]).toBe(APP_ORIGIN);
    // The listener is gone, so a later ready is not answered.
    s.ready();
    expect(s.posted().filter((m) => m.type === "wlo:error")).toHaveLength(1);
  });

  it("Ra2: closing the box before any ready posts nothing", async () => {
    const s = setup();
    const run = runBookmarklet(CONFIG, s.env);
    close(s);
    await run;
    expect(s.tab.postMessage).not.toHaveBeenCalled();
  });

  it("Ra2: closing the box after received posts nothing more", async () => {
    const s = setup();
    s.clock.at(1_000, () => s.received());
    const run = runBookmarklet(CONFIG, s.env);
    s.ready();
    await run;
    const before = s.tab.postMessage.mock.calls.length;
    close(s);
    expect(s.tab.postMessage).toHaveBeenCalledTimes(before);
  });

  const leave = (s: ReturnType<typeof setup>) => s.win.dispatchEvent(new (s.win as unknown as typeof globalThis).Event("pagehide"));

  it("Rd2: leaving the YouTube page after ready posts one error saying nothing was imported", async () => {
    const s = setup();
    const run = runBookmarklet(CONFIG, s.env);
    s.ready();
    leave(s);
    await run;
    expect(s.posted().filter((m) => m.type === "wlo:error")).toEqual([{ type: "wlo:error", message: STOPPED }]);
    leave(s);
    expect(s.posted().filter((m) => m.type === "wlo:error")).toHaveLength(1);
  });

  it("Rd2: leaving the page after received, or with no ready tab, posts nothing", async () => {
    const received = setup();
    received.clock.at(1_000, () => received.received());
    const run = runBookmarklet(CONFIG, received.env);
    received.ready();
    await run;
    const before = received.tab.postMessage.mock.calls.length;
    leave(received);
    expect(received.tab.postMessage).toHaveBeenCalledTimes(before);

    const silent = setup();
    const second = runBookmarklet(CONFIG, silent.env);
    leave(silent);
    await second;
    expect(silent.tab.postMessage).not.toHaveBeenCalled();
  });

  it("Rd2: closing the box removes the pagehide listener", async () => {
    const s = setup();
    const removed = vi.spyOn(s.win, "removeEventListener");
    const run = runBookmarklet(CONFIG, s.env);
    close(s);
    await run;
    expect(removed).toHaveBeenCalledWith("pagehide", expect.any(Function));
  });

  it("Ra2: a second click on the bookmark tells the first run's tab", async () => {
    const s = setup();
    const first = runBookmarklet(CONFIG, s.env);
    s.ready();
    const second = runBookmarklet(CONFIG, s.env);
    expect(s.posted().filter((m) => m.type === "wlo:error")).toEqual([{ type: "wlo:error", message: STOPPED }]);
    await Promise.all([first, second]);
  });

  it("Ra2: a run that already told the tab it failed does not say it again on close", async () => {
    const s = setup({ pageSize: 5 });
    const run = runBookmarklet(CONFIG, s.env);
    s.ready();
    await run;
    expect(s.posted().filter((m) => m.type === "wlo:error")).toHaveLength(1);
    close(s);
    expect(s.posted().filter((m) => m.type === "wlo:error")).toHaveLength(1);
  });
});

describe("runBookmarklet: another page opened during the scroll (Ra4)", () => {
  const OTHER_PLAYLIST = "/playlist?list=PLsomethingElse";

  it("Ra4: a playlist opened during the scroll is not sent; the ready tab is told", async () => {
    const s = setup();
    s.clock.at(100, () => s.win.history.pushState({}, "", OTHER_PLAYLIST));
    const run = runBookmarklet(CONFIG, s.env);
    s.ready();
    await run;
    const types = s.posted().map((m) => m.type);
    expect(types).not.toContain("wlo:list");
    expect(types.at(-1)).toBe("wlo:error");
    expect((s.posted().at(-1) as { message?: string }).message).toContain("Open your Watch Later list");
    expect(s.boxText()).toContain("Open your Watch Later list");
    expect(s.button("Copy the list")).toBeUndefined();
  });

  it("Ra4: a tab that says ready only afterwards is told too, and gets no list", async () => {
    const s = setup();
    s.clock.at(100, () => s.win.history.pushState({}, "", OTHER_PLAYLIST));
    await runBookmarklet(CONFIG, s.env);
    expect(s.tab.postMessage).not.toHaveBeenCalled();
    s.ready();
    expect(s.posted().map((m) => m.type)).toEqual(["wlo:error"]);
  });
});

describe("runBookmarklet: the progress message (Ra6)", () => {
  it("Ra6: more rows loaded than the header says leaves total out of the message and the box", async () => {
    const s = setup();
    const total = s.document.querySelector("ytd-playlist-byline-renderer .metadata-stats span") as HTMLElement;
    total.textContent = "10";
    const run = runBookmarklet(CONFIG, s.env);
    expect(s.boxText()).toBe("Loading your list: 12 so far");
    s.ready();
    await run;
    expect(s.posted()[0]).toEqual({ type: "wlo:progress", loaded: 12 });
  });
});

describe("runBookmarklet: the button takes focus (Ra3)", () => {
  it("Ra3: the Copy the list button has focus when it appears, and clicking it still copies", async () => {
    const writeText = vi.fn(async (_text: string) => {});
    const s = setup({ blocked: true, clipboard: writeText });
    await runBookmarklet(CONFIG, s.env);
    const button = s.button("Copy the list");
    expect(button).toBeDefined();
    expect(s.document.activeElement).toBe(button);
    button?.click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
  });
});
