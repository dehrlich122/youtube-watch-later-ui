import { expect } from "@playwright/test";
import { FIXTURE, openWatchLater, SITE, test } from "./helpers";

const ROWS = "ytd-playlist-video-renderer";
const CONTINUATION = "ytd-continuation-item-renderer";

test("the fixture pages in as the window scrolls to the end", async ({ page }) => {
  await page.goto(`${FIXTURE}?pageSize=4`);
  await expect(page.locator(ROWS)).toHaveCount(4);
  await expect(page.locator(CONTINUATION)).toHaveCount(1);

  // Scroll to the bottom until the continuation element is gone, as the bookmarklet will.
  await expect(async () => {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.locator(CONTINUATION)).toHaveCount(0, { timeout: 1000 });
  }).toPass({ timeout: 10_000 });
  await expect(page.locator(ROWS)).toHaveCount(12);
});

test("the built app shows its heading", async ({ page }) => {
  await page.goto(`${SITE}/`);
  await expect(page.getByRole("heading", { name: "Watch Later Organizer", level: 1 })).toBeVisible();
});

test("the fixture is served under the YouTube origin by routing the address to the fixture server", async ({ page }) => {
  await openWatchLater(page);
  expect(await page.evaluate(() => location.origin)).toBe("https://www.youtube.com");
  expect(await page.evaluate(() => location.pathname + location.search)).toBe("/playlist?list=WL");
  await expect(page.locator(ROWS)).toHaveCount(12);
  await expect(page.locator(CONTINUATION)).toHaveCount(0);
});
