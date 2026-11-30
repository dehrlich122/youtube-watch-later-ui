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
  const boxText = () => host.document.querySelector("#wlo-bookmarklet-status > div")?.textContent ?? "";
  const button = (label: string) =>
    Array.from(host.document.querySelectorAll("#wlo-bookmarklet-status button")).find(
      (b) => b.textContent === label,
    ) as HTMLElement | undefined;
  const posted = () => tab.postMessage.mock.calls.map((call) => call[0] as { type: string; payload?: ExportPayload });
  return { tab, clock, env, ready, boxText, button, posted, ...host };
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
    expect(s.boxText()).toContain("Sent 12 videos");
  });

  it("waits for ready when the list is complete before it, then sends", async () => {
    const s = setup();
    s.clock.at(5_000, () => s.ready());
    await runBookmarklet(CONFIG, s.env);
    expect(s.posted().map((m) => m.type)).toEqual(["wlo:progress", "wlo:list"]);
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
    (s.document.querySelector('#wlo-bookmarklet-status button[aria-label="Close"]') as HTMLElement).click();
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
