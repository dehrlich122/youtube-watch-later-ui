import { describe, expect, it, vi } from "vitest";
import { openAppTab } from "./handoff";
import { APP_ORIGIN, deliver, fakeTab, hostWindow } from "./testHost";

const IMPORT_URL = `${APP_ORIGIN}/watch-later/#import`;

function setup(blocked = false) {
  const tab = fakeTab();
  const host = hostWindow({ tab: blocked ? null : tab });
  const onReady = vi.fn();
  const onReceived = vi.fn();
  const appTab = openAppTab({ window: host.win, importUrl: IMPORT_URL, onReady, onReceived });
  return { ...host, tab, appTab, onReady, onReceived };
}

describe("openAppTab", () => {
  it("opens the import page in a new tab", () => {
    const { open } = setup();
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(IMPORT_URL, "_blank");
  });

  it("returns null when no tab could be opened, and listens to nothing", () => {
    const { appTab, win, onReady } = setup(true);
    expect(appTab).toBeNull();
    deliver(win, { data: { type: "wlo:ready" }, origin: APP_ORIGIN, source: {} });
    expect(onReady).not.toHaveBeenCalled();
  });

  it("hears ready and received from the app tab at the app's origin", () => {
    const { appTab, win, tab, onReady, onReceived } = setup();
    expect(appTab?.ready).toBe(false);
    deliver(win, { data: { type: "wlo:ready" }, origin: APP_ORIGIN, source: tab });
    expect(appTab?.ready).toBe(true);
    expect(onReady).toHaveBeenCalledTimes(1);
    deliver(win, { data: { type: "wlo:received", accepted: false, reasons: ["version: expected 1", 7] }, origin: APP_ORIGIN, source: tab });
    expect(onReceived).toHaveBeenCalledWith(false, ["version: expected 1"]);
    deliver(win, { data: { type: "wlo:received", accepted: true, reasons: [] }, origin: APP_ORIGIN, source: tab });
    expect(onReceived).toHaveBeenLastCalledWith(true, []);
  });

  it("Ra1: answers every ready, so a tab that was reloaded or came back to the page hears from us again", () => {
    const { appTab, win, tab, onReady } = setup();
    deliver(win, { data: { type: "wlo:ready" }, origin: APP_ORIGIN, source: tab });
    deliver(win, { data: { type: "wlo:ready" }, origin: APP_ORIGIN, source: tab });
    expect(onReady).toHaveBeenCalledTimes(2);
    expect(appTab?.ready).toBe(true);
    expect(appTab?.received).toBe(false);
  });

  it("Ra1: a ready after received is answered with nothing", () => {
    const { appTab, win, tab, onReady } = setup();
    deliver(win, { data: { type: "wlo:ready" }, origin: APP_ORIGIN, source: tab });
    deliver(win, { data: { type: "wlo:received", accepted: true, reasons: [] }, origin: APP_ORIGIN, source: tab });
    expect(appTab?.received).toBe(true);
    deliver(win, { data: { type: "wlo:ready" }, origin: APP_ORIGIN, source: tab });
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it("ignores a message from another origin, from another source, or in another shape", () => {
    const { appTab, win, tab, onReady, onReceived } = setup();
    deliver(win, { data: { type: "wlo:ready" }, origin: "https://evil.example.test", source: tab });
    deliver(win, { data: { type: "wlo:ready" }, origin: APP_ORIGIN, source: fakeTab() });
    deliver(win, { data: { type: "wlo:ready" }, origin: APP_ORIGIN, source: null });
    deliver(win, { data: { type: "wlo:received", accepted: true }, origin: "https://www.youtube.com", source: tab });
    deliver(win, { data: { type: "wlo:received", accepted: "yes" }, origin: APP_ORIGIN, source: tab });
    deliver(win, { data: { type: "other:ready" }, origin: APP_ORIGIN, source: tab });
    deliver(win, { data: "wlo:ready", origin: APP_ORIGIN, source: tab });
    deliver(win, { data: null, origin: APP_ORIGIN, source: tab });
    expect(onReady).not.toHaveBeenCalled();
    expect(onReceived).not.toHaveBeenCalled();
    expect(appTab?.ready).toBe(false);
  });

  it("posts only to the app tab and only with the app's origin as the target, never *", () => {
    const { appTab, tab } = setup();
    appTab?.post({ type: "wlo:progress", loaded: 3 });
    appTab?.post({ type: "wlo:error", message: "no" });
    expect(tab.postMessage).toHaveBeenCalledTimes(2);
    for (const call of tab.postMessage.mock.calls) expect(call[1]).toBe(APP_ORIGIN);
  });

  it("stops listening once disposed", () => {
    const { appTab, win, tab, onReady } = setup();
    appTab?.dispose();
    deliver(win, { data: { type: "wlo:ready" }, origin: APP_ORIGIN, source: tab });
    expect(onReady).not.toHaveBeenCalled();
  });
});

describe("waitForReady", () => {
  function clock() {
    let time = 0;
    return {
      now: () => time,
      sleep: async (ms: number) => {
        time += ms;
      },
    };
  }

  it("resolves true when ready comes while waiting", async () => {
    const { appTab, win, tab } = setup();
    const c = clock();
    const sleep = c.sleep;
    let calls = 0;
    c.sleep = async (ms) => {
      await sleep(ms);
      if (++calls === 5) deliver(win, { data: { type: "wlo:ready" }, origin: APP_ORIGIN, source: tab });
    };
    expect(await appTab?.waitForReady(30_000, c)).toBe(true);
    expect(c.now()).toBe(500);
  });

  it("resolves false after the time is up", async () => {
    const { appTab } = setup();
    const c = clock();
    expect(await appTab?.waitForReady(30_000, c)).toBe(false);
    expect(c.now()).toBeGreaterThanOrEqual(30_000);
    expect(c.now()).toBeLessThan(30_200);
  });

  it("resolves false at once when the tab was closed, or the wait aborted", async () => {
    const closed = setup();
    closed.tab.closed = true;
    expect(await closed.appTab?.waitForReady(30_000, clock())).toBe(false);
    const aborted = setup();
    const abort = new AbortController();
    abort.abort();
    expect(await aborted.appTab?.waitForReady(30_000, clock(), abort.signal)).toBe(false);
  });
});

describe("waitForReceived", () => {
  function clock() {
    let time = 0;
    return {
      now: () => time,
      sleep: async (ms: number) => {
        time += ms;
      },
    };
  }

  it("Ra1: resolves true as soon as the app answers", async () => {
    const { appTab, win, tab } = setup();
    const c = clock();
    const sleep = c.sleep;
    let calls = 0;
    c.sleep = async (ms) => {
      await sleep(ms);
      if (++calls === 3) deliver(win, { data: { type: "wlo:received", accepted: true, reasons: [] }, origin: APP_ORIGIN, source: tab });
    };
    expect(await appTab?.waitForReceived(10_000, c)).toBe(true);
    expect(c.now()).toBe(300);
  });

  it("Ra1: resolves false after the limit, when the tab is closed, and when aborted", async () => {
    const silent = setup();
    const c = clock();
    expect(await silent.appTab?.waitForReceived(10_000, c)).toBe(false);
    expect(c.now()).toBeGreaterThanOrEqual(10_000);
    expect(c.now()).toBeLessThan(10_200);
    const closed = setup();
    closed.tab.closed = true;
    expect(await closed.appTab?.waitForReceived(10_000, clock())).toBe(false);
    const aborted = setup();
    const abort = new AbortController();
    abort.abort();
    expect(await aborted.appTab?.waitForReceived(10_000, clock(), abort.signal)).toBe(false);
  });
});
