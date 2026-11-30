import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const FIXTURE_HTML = readFileSync(new URL("./watch-later.html", import.meta.url), "utf8");

/** The address the real page has; the fixture is loaded as if it were served from here. */
const WATCH_LATER_URL = "https://www.youtube.com/playlist?list=WL";

export interface LoadFixtureOptions {
  /** Switches paging on: this many rows first, then this many more each time the window scrolls to the bottom. */
  pageSize?: number;
}

/**
 * Loads `watch-later.html` into jsdom with its script run, at the Watch Later address, and returns the document.
 * The window is `document.defaultView`; jsdom has no layout, so a `scroll` event on it counts as "at the bottom"
 * and the next page arrives after about 300 ms of the window's own timers.
 */
export function loadFixture(options: LoadFixtureOptions = {}): Document {
  const url = options.pageSize ? `${WATCH_LATER_URL}&pageSize=${options.pageSize}` : WATCH_LATER_URL;
  return new JSDOM(FIXTURE_HTML, { url, runScripts: "dangerously" }).window.document;
}
