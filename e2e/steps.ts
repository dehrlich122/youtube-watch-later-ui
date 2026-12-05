// Steps the M3 specs share (sync, marks, details from YouTube, the account and the old data), on top of helpers.ts:
// an import with its details waited for, a mark that waits until the Worker answered, what the stand-in said about a
// video, and reading a downloaded file.
import { readFile } from "node:fs/promises";
import { type Download, expect, type Locator, type Page } from "@playwright/test";
import { cardFor, type FixtureVideo, importFromWatchLater, seeList } from "./helpers";
import { STANDIN_PORT } from "./playwright.config";

/** What the stand-in's `videos.list` answers for one id (an item of YouTube's answer, as the Worker reads it). */
export interface StandInItem {
  id: string;
  snippet: { publishedAt: string; categoryId: string; tags: string[]; defaultAudioLanguage: string };
  statistics: { viewCount: string };
  topicDetails: { topicCategories: string[] };
}

// Must equal YOUTUBE_API_KEY in worker/wrangler.e2e.vars (an invented value, as standin.mjs says).
const YOUTUBE_KEY = "e2e-not-a-secret-youtube-key";

/** Asks the stand-in what YouTube would say about these ids: the details a test expects to find on the page. */
export async function standInDetails(ids: string[]): Promise<Map<string, StandInItem>> {
  const response = await fetch(`http://127.0.0.1:${STANDIN_PORT}/youtube/v3/videos?key=${YOUTUBE_KEY}&id=${ids.join(",")}`);
  const body = (await response.json()) as { items: StandInItem[] };
  return new Map(body.items.map((item) => [item.id, item]));
}

/** The videos in the browser's copy of the list (`wlo.copy`, kept after every change), or none when there is no copy. */
export async function copiedVideos(app: Page): Promise<{ id: string; enrichment?: string; uploadedAt?: string; viewCount?: number }[]> {
  return app.evaluate(() => {
    const copy = JSON.parse(window.localStorage.getItem("wlo.copy") ?? "null");
    return copy?.library?.videos ?? [];
  });
}

/** Waits until YouTube has answered for every video of the list (found, or not found) and the page has kept it. */
export async function waitForDetails(app: Page): Promise<void> {
  await expect
    .poll(
      async () => {
        const videos = await copiedVideos(app);
        return videos.length > 0 && videos.every((video) => video.enrichment !== undefined);
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  await expect(app.getByText(/^Getting details/)).toHaveCount(0);
}

/** Imports the fixture, waits for its details and opens the list page: the tab the person would be looking at. */
export async function importedList(page: Page, options: Parameters<typeof importFromWatchLater>[1] = {}): Promise<Page> {
  const app = await importFromWatchLater(page, options);
  await waitForDetails(app);
  await seeList(app);
  return app;
}

/** The ids of the cards on the page, in the order shown. */
export async function cardIds(app: Page): Promise<string[]> {
  const links = await app.locator("article a.card__link").evaluateAll((anchors) => anchors.map((anchor) => (anchor as HTMLAnchorElement).href));
  return links.map((href) => new URL(href).searchParams.get("v") ?? "");
}

type Button = "Mark watched" | "Mark not watched" | "Hide" | "Unhide";

/** A card's button, found by the name it has for a screen reader (`Hide: <title>`). */
export function cardButton(app: Page, video: FixtureVideo, name: Button): Locator {
  return cardFor(app, video.id).getByRole("button", { name: `${name}: ${video.title}`, exact: true });
}

/** Presses a card's button and waits until the Worker has answered the change, so a reload after it cannot lose it. */
export async function markSaved(app: Page, video: FixtureVideo, name: Button): Promise<void> {
  await Promise.all([
    app.waitForResponse((response) => response.request().method() === "PATCH" && response.ok()),
    cardButton(app, video, name).click(),
  ]);
}

/** The line above the grid that says what was marked, with "Undo". */
export function markLine(app: Page, words: string): Locator {
  return app.locator(".sync-line").filter({ hasText: words });
}

/** A downloaded JSON file, read. */
export async function readJsonDownload<T>(download: Download): Promise<T> {
  return JSON.parse(await readFile(await download.path(), "utf8")) as T;
}
