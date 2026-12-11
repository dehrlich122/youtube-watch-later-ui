// Steps the M3 specs share (sync, marks, details from YouTube, the account and the old data), on top of helpers.ts:
// an import with its details waited for, a mark that waits until the Worker answered, what the stand-in said about a
// video, labelling (M4: its line, how often the app asked the Worker, and which group a card sits in), and reading a
// downloaded file.
import { readFile } from "node:fs/promises";
import { type BrowserContext, type Download, expect, type Locator, type Page } from "@playwright/test";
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

/** A video of the browser's copy of the list, as far as the specs read it. */
export interface CopiedVideo {
  id: string;
  enrichment?: string;
  uploadedAt?: string;
  viewCount?: number;
  /** "done" or "failed"; absent while the video waits for labels. */
  classification?: string;
  genre?: string;
  format?: string;
  summary?: string;
  /** The `LABELS_VERSION` the video was labelled under; absent on a list labelled before versions existed. */
  labelsVersion?: number;
}

/** The videos in the browser's copy of the list (`wlo.copy`, kept after every change), or none when there is no copy. */
export async function copiedVideos(app: Page): Promise<CopiedVideo[]> {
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

/**
 * Opens the filters panel (unless it is already open) and returns it. While it is open the page behind it is inert:
 * a card or the header can be used again only after `closeFilters`.
 */
export async function openFilters(app: Page): Promise<Locator> {
  const dialog = filtersDialog(app);
  if (!(await dialog.isVisible())) await filtersButton(app).click();
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Closes the filters panel with its last button ("Show 37 videos") and waits until it is gone. */
export async function closeFilters(app: Page): Promise<void> {
  const dialog = filtersDialog(app);
  await showButton(dialog).click();
  await expect(dialog).toBeHidden();
}

/** Opens the filters panel, runs `action` on it, closes the panel again and returns what the action returned. */
export async function inFilters<T>(app: Page, action: (dialog: Locator) => Promise<T>): Promise<T> {
  const result = await action(await openFilters(app));
  await closeFilters(app);
  return result;
}

/** The filters panel (a dialog), open or not. */
export function filtersDialog(app: Page): Locator {
  return app.getByRole("dialog", { name: "Filters" });
}

/** The panel's last button ("Show 37 videos"), which closes it. */
export function showButton(dialog: Locator): Locator {
  return dialog.getByRole("button", { name: /^Show \d+ videos?$/ });
}

/** The "Filters" button of the toolbar, whatever count it carries. */
export function filtersButton(app: Page): Locator {
  return app.getByRole("button", { name: /^Filters/ });
}

/** The row of removable chips for the filters that are on (absent when none is on). */
export function activeRow(app: Page): Locator {
  return app.getByRole("group", { name: "Filters that are on" });
}

/** Waits until a locator's element has finished sliding in, so a measurement of its box is the resting one. */
export async function settled(locator: Locator): Promise<void> {
  await locator.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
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

/** The labelling line (`data-line="labelling"`): "Labelling: n of total" while it runs, why it stopped, else empty. */
export function labellingLine(app: Page): Locator {
  return app.locator('[data-line="labelling"]');
}

/**
 * Starts recording every wording the labelling line shows in pages opened in `context` from now on (the app tab the
 * bookmarklet opens is one), so a short run can still be seen to have counted. Read with `labellingWordsSeen`.
 */
export async function recordLabellingLine(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { __labellingSeen: string[] }).__labellingSeen = seen;
    new MutationObserver(() => {
      const text = document.querySelector('[data-line="labelling"]')?.textContent?.trim() ?? "";
      if (text !== "" && seen.at(-1) !== text) seen.push(text);
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
}

/** What `recordLabellingLine` saw in this page, in order, without repeats of the same words in a row. */
export function labellingWordsSeen(app: Page): Promise<string[]> {
  return app.evaluate(() => (window as unknown as { __labellingSeen?: string[] }).__labellingSeen ?? []);
}

/** Counts the `POST /classify` requests made by any page of `context` from now on. */
export function watchClassify(context: BrowserContext): { count(): number } {
  let count = 0;
  context.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/classify") count++;
  });
  return { count: () => count };
}

/** Waits until every video YouTube found has a label verdict ("done" or "failed") in the page's copy, and the labelling line is empty. */
export async function waitForLabelled(app: Page): Promise<void> {
  await expect
    .poll(
      async () => {
        const videos = (await copiedVideos(app)).filter((video) => video.enrichment === "found");
        return videos.length > 0 && videos.every((video) => video.classification !== undefined);
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  await expect(labellingLine(app)).toHaveText("");
}

/** A group (section) of the list page: its heading, the count its heading states, and the ids of its cards. */
export interface PageGroup {
  label: string;
  count: number;
  ids: string[];
}

/** The titled groups of the list page, in the order shown (none when the list is grouped by "None"). */
export function groupsOnPage(app: Page): Promise<PageGroup[]> {
  return app.locator(".sections > section").evaluateAll((sections) =>
    sections
      .filter((section) => section.querySelector(".section__name") !== null)
      .map((section) => ({
        label: section.querySelector(".section__name")?.textContent ?? "",
        count: Number.parseInt(section.querySelector(".section__totals")?.textContent ?? "", 10),
        ids: [...section.querySelectorAll("a.card__link")].map((link) => new URL((link as HTMLAnchorElement).href).searchParams.get("v") ?? ""),
      })),
  );
}

/** A downloaded JSON file, read. */
export async function readJsonDownload<T>(download: Download): Promise<T> {
  return JSON.parse(await readFile(await download.path(), "utf8")) as T;
}
