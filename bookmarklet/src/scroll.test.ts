import { describe, expect, it } from "vitest";
import { loadFixture } from "../fixtures/loadFixture";
import { countRows, hasMoreToLoad } from "./readPage";
import { knownTotal, type ScrollProgress, scrollToEnd } from "./scroll";
import { fakeClock } from "./testHost";

function windowOf(document: Document) {
  return document.defaultView as Window & typeof globalThis;
}

function addRow(document: Document) {
  const rows = document.querySelectorAll("ytd-playlist-video-renderer");
  const last = rows[rows.length - 1];
  last?.after(last.cloneNode(true));
}

describe("scrollToEnd", () => {
  it("returns at once, after one look, when every row is loaded and no continuation element is there", async () => {
    const document = loadFixture();
    const clock = fakeClock();
    const seen: ScrollProgress[] = [];
    const result = await scrollToEnd({
      ...clock,
      document,
      scrollToBottom: () => {
        throw new Error("should not scroll");
      },
      onProgress: (p) => seen.push(p),
    });
    expect(result).toEqual({ ok: true });
    expect(seen).toEqual([{ loaded: 12, total: 15 }]);
  });

  it("scrolls the fixture to the end as pages arrive, reporting rows loaded and the header count", async () => {
    const document = loadFixture({ pageSize: 5 });
    const win = windowOf(document);
    const seen: ScrollProgress[] = [];
    const result = await scrollToEnd({
      document,
      now: () => Date.now(),
      // The fixture's next page arrives on the window's own real timers, about 300 ms after a scroll.
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, 40))),
      scrollToBottom: () => win.dispatchEvent(new win.Event("scroll")),
      onProgress: (p) => seen.push(p),
    });
    expect(result).toEqual({ ok: true });
    expect(countRows(document)).toBe(12);
    expect(hasMoreToLoad(document)).toBe(false);
    expect(seen).toEqual([
      { loaded: 5, total: 15 },
      { loaded: 10, total: 15 },
      { loaded: 12, total: 15 },
    ]);
  });

  it("fails with an error, and no list, when no row arrives for 20 seconds while more is still to load", async () => {
    const document = loadFixture({ pageSize: 5 });
    const clock = fakeClock();
    let scrolls = 0;
    const result = await scrollToEnd({
      ...clock,
      document,
      scrollToBottom: () => {
        scrolls += 1;
      },
      onProgress: () => {},
    });
    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ message: expect.stringContaining("Nothing was sent") });
    expect(result).toMatchObject({ message: expect.stringContaining("5 videos") });
    expect(clock.elapsed()).toBeGreaterThanOrEqual(20_000);
    expect(clock.elapsed()).toBeLessThan(21_000);
    expect(scrolls).toBeGreaterThan(10);
  });

  it("restarts the 20 seconds each time a row arrives, so a slow list that keeps growing still finishes", async () => {
    const document = loadFixture({ pageSize: 5 });
    const clock = fakeClock();
    for (const offset of [15_000, 30_000, 45_000, 60_000]) clock.at(offset, () => addRow(document));
    clock.at(75_000, () => document.querySelector("ytd-continuation-item-renderer")?.remove());
    const result = await scrollToEnd({ ...clock, document, scrollToBottom: () => {}, onProgress: () => {} });
    expect(result).toEqual({ ok: true });
    expect(countRows(document)).toBe(9);
    expect(clock.elapsed()).toBeGreaterThanOrEqual(75_000);
  });

  it("fails when the page never shows a list (it may still be drawing), rather than sending an empty one", async () => {
    const document = loadFixture();
    document.body.replaceChildren();
    const clock = fakeClock();
    const result = await scrollToEnd({ ...clock, document, scrollToBottom: () => {}, onProgress: () => {} });
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining("Could not find the Watch Later list") });
  });

  it("does not finish while rows are still arriving in the moment the continuation element leaves", async () => {
    const document = loadFixture({ pageSize: 5 });
    const clock = fakeClock();
    const seen: number[] = [];
    // The continuation goes first; one more row shows up during the confirming look.
    clock.at(1_000, () => document.querySelector("ytd-continuation-item-renderer")?.remove());
    clock.at(1_300, () => addRow(document));
    const result = await scrollToEnd({
      ...clock,
      document,
      scrollToBottom: () => {},
      onProgress: (p) => seen.push(p.loaded),
    });
    expect(result).toEqual({ ok: true });
    expect(seen.at(-1)).toBe(6);
  });

  it("stops when the signal is aborted", async () => {
    const document = loadFixture({ pageSize: 5 });
    const clock = fakeClock();
    const abort = new AbortController();
    clock.at(1_000, () => abort.abort());
    const result = await scrollToEnd({
      ...clock,
      document,
      scrollToBottom: () => {},
      onProgress: () => {},
      signal: abort.signal,
    });
    expect(result).toEqual({ ok: false, message: "Stopped." });
    expect(clock.elapsed()).toBeLessThan(2_000);
  });
});

describe("knownTotal", () => {
  it("Ra6: is the header's count, unless it is missing or the rows already pass it", () => {
    expect(knownTotal({ loaded: 12, total: 15 })).toBe(15);
    expect(knownTotal({ loaded: 15, total: 15 })).toBe(15);
    expect(knownTotal({ loaded: 13, total: 12 })).toBeUndefined();
    expect(knownTotal({ loaded: 13 })).toBeUndefined();
  });
});
