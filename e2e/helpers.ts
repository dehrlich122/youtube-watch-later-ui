// Steps the specs share: the fixture served under YouTube's address, a browser context that cannot reach the
// internet (and says so if anything tried), running the built bookmarklet, and reading the app's pages.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { type BrowserContext, test as base, expect, type Locator, type Page } from "@playwright/test";
import { FIXTURE_PORT, SITE_PORT } from "./playwright.config";

export const SITE = `http://127.0.0.1:${SITE_PORT}`;
export const FIXTURE = `http://127.0.0.1:${FIXTURE_PORT}/watch-later.html`;
const WATCH_LATER = "https://www.youtube.com/playlist?list=WL";

/** What youtube.com sends with its pages: no string may reach a markup or script sink, so the bookmarklet is held to it. */
const YOUTUBE_POLICY = "require-trusted-types-for 'script'";

/** One row of bookmarklet/fixtures/watch-later.html, as the app should show it. `channel` is absent on the row with none. */
export interface FixtureVideo {
  id: string;
  title: string;
  channel?: string;
  /** The length as a card shows it. */
  length: string;
}

// Invented data, copied from the fixture (bookmarklet/fixtures/README.md lists the rows).
export const FIXTURE_VIDEOS: FixtureVideo[] = [
  { id: "fxtAAAAAA01", title: "Invented basics, part one", channel: "Alpha Demo Channel", length: "4:05" },
  { id: "fxtAAAAAA02", title: "A longer lesson with a made-up topic", channel: "Beta Sample Studio", length: "12:34" },
  { id: "fxtAAAAAA03", title: "Feature-length invented documentary", channel: "Alpha Demo Channel", length: "1:02:03" },
  { id: "fxtAAAAAA04", title: "Linked by channel id, not by handle", channel: "Gamma Placeholder", length: "10:01" },
  { id: "fxtAAAAAA05", title: "An item with no channel at all", length: "3:08" },
  { id: "fxtAAAAAA06", title: "Tom & Jerry's \"quiet\" Q&A <live> session", channel: "Beta Sample Studio", length: "30:05" },
  { id: "fxtAAAAAA07", title: "日本語のタイトル и русский заголовок — café ünïcode", channel: "Канал Дельта 日本", length: "0:59" },
  { id: "fxtAAAAAA08", title: "Right at the ten-minute mark", channel: "Gamma Placeholder", length: "10:00" },
  { id: "fxtAAAAAA09", title: "Over ten hours, hour field has two digits", channel: "Epsilon Archive", length: "10:05:00" },
  { id: "fxtAAAAAA10", title: "Exactly one hour", channel: "Alpha Demo Channel", length: "1:00:00" },
  { id: "fxtAAAAAA11", title: "Id with an underscore and a dash", channel: "Epsilon Archive", length: "0:03" },
  { id: "fxt_AAAA-12", title: "Last row of the invented list", channel: "Beta Sample Studio", length: "15:20" },
];

function watchUrl(id: string): string {
  return `https://www.youtube.com/watch?v=${id}`;
}

// 1x1 transparent GIF: the thumbnail every card asks i.ytimg.com for.
const PIXEL = Buffer.from("R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==", "base64");

/** The hosts a page may ask for: this machine, and the two real ones that are answered here instead. */
const ALLOWED_HOSTS = new Set(["127.0.0.1", "www.youtube.com", "i.ytimg.com"]);

/** What `guardContext` set up; `offenders` lists the address of every request that was for any other host. */
interface Guard {
  context: BrowserContext;
  offenders: string[];
}

/**
 * Makes a context safe to run the flow in: the YouTube address is answered by the fixture server, thumbnails by a
 * local image, clipboard access is granted, and a request to any other host is refused and recorded.
 */
export async function guardContext(context: BrowserContext): Promise<Guard> {
  const offenders: string[] = [];
  context.on("request", (request) => {
    const url = new URL(request.url());
    if ((url.protocol === "http:" || url.protocol === "https:") && !ALLOWED_HOSTS.has(url.hostname)) offenders.push(request.url());
  });
  await context.route(
    (url) => !ALLOWED_HOSTS.has(url.hostname),
    (route) => route.abort(),
  );
  await context.route("https://i.ytimg.com/**", (route) => route.fulfill({ contentType: "image/gif", body: PIXEL }));
  await context.route("https://www.youtube.com/**", async (route) => {
    const { search } = new URL(route.request().url());
    const response = await route.fetch({ url: `${FIXTURE}${search}` });
    await route.fulfill({ response, headers: { ...response.headers(), "content-security-policy": YOUTUBE_POLICY } });
  });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  return { context, offenders };
}

async function closeGuarded({ context, offenders }: Guard): Promise<void> {
  await context.close();
  expect(offenders, "requests that left the machine").toEqual([]);
}

/** `context` (and so `page`) is guarded in every test; `freshContext` makes another guarded one, with empty storage. */
export const test = base.extend<{ freshContext: () => Promise<BrowserContext> }>({
  context: async ({ context }, use) => {
    const guard = await guardContext(context);
    await use(context);
    expect(guard.offenders, "requests that left the machine").toEqual([]);
  },
  freshContext: async ({ browser }, use) => {
    const made: Guard[] = [];
    await use(async () => {
      const guard = await guardContext(await browser.newContext());
      made.push(guard);
      return guard.context;
    });
    for (const guard of made) await closeGuarded(guard);
  },
});

/** Opens Watch Later under YouTube's address; `pageSize` makes the fixture load that many rows at a time. */
export async function openWatchLater(page: Page, pageSize?: number): Promise<void> {
  await page.goto(pageSize === undefined ? WATCH_LATER : `${WATCH_LATER}&pageSize=${pageSize}`);
}

/** Takes one video out of the fixture page, as if it had left Watch Later. */
async function removeRow(page: Page, id: string): Promise<void> {
  await page.evaluate((videoId) => {
    document.querySelector(`a#video-title[href*="v=${videoId}&"]`)?.closest("ytd-playlist-video-renderer")?.remove();
  }, id);
}

/** The bookmarklet as the script a bookmark would run: the e2e build's link, without `javascript:` and decoded. */
async function bookmarkletScript(): Promise<string> {
  const link = await readFile(fileURLToPath(new URL("../bookmarklet/dist/bookmarklet.e2e.txt", import.meta.url)), "utf8");
  return decodeURIComponent(link.trim().slice("javascript:".length));
}

/**
 * Adds a button to the fixture page whose click runs the bookmarklet, then clicks it: a real click, so the browser
 * counts it as the user action that lets the new tab open. With `blockTab`, `window.open` returns null first.
 *
 * The page holds youtube.com's Trusted Types policy, which refuses a script made from a string, so the script is
 * defined as a function through the debugging protocol (which the policy does not apply to) and the button calls it.
 */
async function clickBookmarklet(page: Page, blockTab: boolean): Promise<void> {
  const script = await bookmarkletScript();
  await page.evaluate(`void (window.runBookmarklet = () => {${script}})`);
  await page.evaluate((block) => {
    if (block) window.open = () => null;
    document.getElementById("run-bookmarklet")?.remove();
    const button = document.createElement("button");
    button.id = "run-bookmarklet";
    button.textContent = "Run bookmarklet";
    Object.assign(button.style, { position: "fixed", top: "8px", right: "8px", zIndex: "2147483646" });
    button.addEventListener("click", () => (window as unknown as { runBookmarklet(): void }).runBookmarklet());
    document.body.append(button);
  }, blockTab);
  await page.getByRole("button", { name: "Run bookmarklet" }).click();
}

/** Runs the bookmarklet on the open Watch Later page; returns the app tab it opens. */
export async function runBookmarklet(page: Page): Promise<Page> {
  const opened = page.waitForEvent("popup");
  await clickBookmarklet(page, false);
  return opened;
}

/** Runs it with new tabs blocked, so it reads the list and offers to copy it. */
export async function runBookmarkletWithoutTab(page: Page): Promise<void> {
  await clickBookmarklet(page, true);
}

/** The bookmarklet's status box on the YouTube page. */
export function statusBox(page: Page): Locator {
  return page.getByRole("status");
}

const IMPORTED = "Your list is imported";

/** Waits for the app tab to say the list is imported. */
export async function waitForImported(app: Page): Promise<void> {
  await expect(app.getByRole("heading", { name: IMPORTED })).toBeVisible({ timeout: 30_000 });
}

/**
 * Opens Watch Later (without the video `without`, when given), runs the bookmarklet and waits until the app tab has
 * the list; returns that tab.
 */
export async function importFromWatchLater(page: Page, options: { pageSize?: number; without?: string } = {}): Promise<Page> {
  await openWatchLater(page, options.pageSize);
  if (options.without !== undefined) await removeRow(page, options.without);
  const app = await runBookmarklet(page);
  await waitForImported(app);
  return app;
}

/** The summary of a first import of the fixture: 12 found, and the 3 the header counts but the page hides. */
export async function expectFirstSummary(app: Page): Promise<void> {
  await expect(app.getByText("Found 12 videos on Watch Later. Your list is ready.")).toBeVisible();
  await expect(app.getByText("3 videos are private or deleted, so they are not shown.")).toBeVisible();
}

/** "See your list" on the Import page: the list page, in the same tab. */
export async function seeList(app: Page): Promise<void> {
  await app.getByRole("link", { name: /^See your list/ }).click();
}

/** The cards on the list page. */
export function cards(app: Page): Locator {
  return app.getByRole("article");
}

/** The card for one video, found by its link to YouTube. */
export function cardFor(app: Page, id: string): Locator {
  return cards(app).filter({ has: app.locator(`a[href="${watchUrl(id)}"]`) });
}

/** One card matches its fixture row: title, channel (or none), length and the link to the video. */
async function expectCard(app: Page, video: FixtureVideo): Promise<void> {
  const card = cardFor(app, video.id);
  await expect(card).toHaveCount(1);
  await expect(card.getByRole("heading", { name: video.title, exact: true })).toBeVisible();
  // The card holds the length, the title and the channel, in that order, and nothing else (no genre on an imported list).
  await expect(card).toHaveText(`${video.length}${video.title}${video.channel ?? ""}`);
  await expect(card.getByRole("link")).toHaveAttribute("href", watchUrl(video.id));
}

/** The list page shows exactly these videos, with no "Sample data" banner. */
export async function expectList(app: Page, videos: FixtureVideo[]): Promise<void> {
  await expect(app.getByText("Sample data", { exact: true })).toHaveCount(0);
  await expect(cards(app)).toHaveCount(videos.length);
  for (const video of videos) await expectCard(app, video);
}

/** The sample list the app opens on when nothing is stored. */
export async function expectSample(app: Page): Promise<void> {
  await expect(app.getByText("Sample data", { exact: true })).toBeVisible();
}
