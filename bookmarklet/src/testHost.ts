// Test helpers: a jsdom window at the Watch Later address whose `open` hands back a fake app tab, and a way to
// deliver a message to it as if the app tab (or somebody else) had posted it.
import { vi } from "vitest";
import { loadFixture } from "../fixtures/loadFixture";

export const APP_ADDRESS = "https://app.example.test/watch-later/";
export const APP_ORIGIN = "https://app.example.test";

export interface FakeTab {
  closed: boolean;
  postMessage: ReturnType<typeof vi.fn>;
}

export function fakeTab(): FakeTab {
  return { closed: false, postMessage: vi.fn() };
}

export interface HostOptions {
  /** What `window.open` returns; null for a blocked pop-up. */
  tab: FakeTab | null;
  /** Page size for the fixture's paging; omit for all rows at once. */
  pageSize?: number;
}

export function hostWindow({ tab, pageSize }: HostOptions) {
  const document = loadFixture(pageSize ? { pageSize } : {});
  const win = document.defaultView as Window & typeof globalThis;
  const open = vi.fn(() => tab);
  win.open = open as unknown as typeof win.open;
  return { win, document, open };
}

/** Fires a `message` event on the window the way the browser would, with the given origin and source. */
export function deliver(win: Window, event: { data: unknown; origin: string; source: unknown }): void {
  const message = new (win as Window & typeof globalThis).Event("message");
  Object.assign(message, event);
  win.dispatchEvent(message);
}

/** A clock whose sleep moves time forward at once and can run something at a chosen time. */
export function fakeClock() {
  let time = 1_000_000;
  const start = time;
  const due: { at: number; run: () => void }[] = [];
  return {
    now: () => time,
    elapsed: () => time - start,
    at(offset: number, run: () => void) {
      due.push({ at: start + offset, run });
    },
    async sleep(ms: number) {
      time += ms;
      for (const item of due.filter((d) => d.at <= time)) {
        due.splice(due.indexOf(item), 1);
        item.run();
      }
    },
  };
}
