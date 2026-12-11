import { readFile } from "node:fs/promises";
import { type Download, expect, type Locator } from "@playwright/test";
import {
  cardFor,
  cards,
  expectList,
  expectSample,
  FIXTURE_VIDEOS,
  importFromWatchLater,
  SITE,
  seeList,
  signedInTest as test,
  signIn,
  test as plainTest,
} from "./helpers";
import { closeFilters, openFilters, waitForLabelled } from "./steps";

const IMPORT_PAGE = `${SITE}/#import`;
const GONE = FIXTURE_VIDEOS[1];

test("text that is not a list is refused and nothing is stored", async ({ page }) => {
  await page.goto(IMPORT_PAGE);
  const box = page.getByLabel("Copied list");
  const refused = page.getByRole("heading", { name: "That list could not be read" });

  await box.fill("this is not a list");
  await page.getByRole("button", { name: "Import pasted list" }).click();
  await expect(refused).toBeVisible();
  await expect(page.getByText("That text is not a list from the bookmarklet.")).toBeVisible();

  await box.fill('{"version": 1, "videos": "none"}');
  await page.getByRole("button", { name: "Import pasted list" }).click();
  await expect(refused).toBeVisible();
  await expect(page.getByText("That text is not a list from the bookmarklet.")).toHaveCount(0);

  // Nothing was kept: the account has no list, so the Import page says so, and the list page is the empty one, not the sample.
  await expect(page.getByText("No list has been imported yet.")).toBeVisible();
  await page.getByRole("link", { name: "Back to the list" }).click();
  await expect(page.getByText("Your list is empty.")).toBeVisible();
  await expect(page.getByText("Sample data", { exact: true })).toHaveCount(0);
  await expect(cards(page)).toHaveCount(0);
});

test("Sign out brings the sample back, and signing in again brings the list back", async ({ page, account }) => {
  const app = await importFromWatchLater(page);
  await expect(app.getByText("It holds 12 videos.")).toBeVisible();
  await seeList(app);
  await expectList(app, FIXTURE_VIDEOS);

  await app.getByRole("button", { name: "Sign out" }).click();
  await expectSample(app);
  await app.getByRole("link", { name: "Import", exact: true }).click();
  await expect(app.getByText("Sign in to see your list.")).toBeVisible();
  await expect(app.getByText("It holds 12 videos.")).toHaveCount(0);
  await app.reload();
  await expect(app.getByText("Sign in to see your list.")).toBeVisible();

  await signIn(app, account);
  await expectList(app, FIXTURE_VIDEOS);
});

test("the import log downloads with a full first entry and a second that names the video that left", async ({ page }) => {
  const dayBefore = new Date().toISOString().slice(0, 10);
  await importFromWatchLater(page, { pageSize: 5 });
  const app = await importFromWatchLater(page, { pageSize: 5, without: GONE.id });

  const [download] = await Promise.all([
    app.waitForEvent("download"),
    app.getByRole("button", { name: "Download import log" }).click(),
  ]);
  const dayAfter = new Date().toISOString().slice(0, 10);
  expect([`watch-later-import-log-${dayBefore}.json`, `watch-later-import-log-${dayAfter}.json`]).toContain(
    download.suggestedFilename(),
  );

  const log = await readDownload(download);
  expect(log.entries).toHaveLength(2);
  expect(log.entries[0].kind).toBe("full");
  expect(log.entries[0].videos).toHaveLength(FIXTURE_VIDEOS.length);
  expect(log.entries[1].kind).toBe("changes");
  expect(log.entries[1].removed).toEqual([GONE.id]);
  expect(log.entries[1].added).toEqual([]);
});

test("an imported list gets genre controls once labelling ends, and its length chips and search narrow the cards", async ({
  page,
}) => {
  const app = await importFromWatchLater(page);
  await seeList(app);
  await expect(cards(app)).toHaveCount(FIXTURE_VIDEOS.length);

  // The stand-in "model" labels the fixture in one pass; the genre controls appear with the labels.
  await waitForLabelled(app);
  await openFilters(app);
  await expect(app.getByRole("group", { name: "Genre" })).toBeVisible();
  await expect(app.getByText(/appear here once your videos are labelled/)).toHaveCount(0);

  // Under five minutes: 4:05, 3:08, 0:59 and 0:03.
  await app.getByRole("button", { name: /^<5/ }).click();
  await closeFilters(app);
  await expect(cards(app)).toHaveCount(4);
  for (const index of [0, 4, 6, 10]) await expect(cardFor(app, FIXTURE_VIDEOS[index].id)).toHaveCount(1);
  await openFilters(app);
  await app.getByRole("button", { name: "Any", exact: true }).click();
  await closeFilters(app);
  await expect(cards(app)).toHaveCount(FIXTURE_VIDEOS.length);

  const search = app.getByRole("searchbox", { name: "Search titles and channels" });
  await search.fill("Alpha Demo");
  await expect(cards(app)).toHaveCount(3);
  await search.fill("Q&A");
  await expect(cards(app)).toHaveCount(1);
  await expect(cardFor(app, FIXTURE_VIDEOS[5].id)).toHaveCount(1);
});

plainTest("the built Import page carries the bookmark link", async ({ page }) => {
  await page.goto(IMPORT_PAGE);
  await expect(page.getByRole("link", { name: "Import Watch Later" })).toHaveAttribute("href", /^javascript:/);
});

plainTest("the paste box uses the same font as the search box", async ({ page }) => {
  await page.goto(SITE);
  const search = page.getByRole("searchbox", { name: "Search titles and channels" });
  const font = (box: Locator) =>
    box.evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.fontFamily, style.fontSize];
    });
  const searchFont = await font(search);
  await page.goto(IMPORT_PAGE);
  expect(await font(page.getByLabel("Copied list"))).toEqual(searchFont);
});

plainTest("an empty status paragraph adds no gap to the stored-list section", async ({ page }) => {
  await page.goto(IMPORT_PAGE);
  const section = page.locator('[aria-labelledby="import-stored"]');
  const before = (await section.boundingBox())?.height;
  await page.getByRole("status").evaluate((element) => element.remove());
  expect((await section.boundingBox())?.height).toBe(before);
});

test("a keyboard-focused imported card draws the focus ring on the card, not the link", async ({ page }) => {
  const app = await importFromWatchLater(page);
  await seeList(app);
  // Labels arrive after import and regroup the list; let that settle so the focused card is not replaced mid-check.
  await waitForLabelled(app);
  await openFilters(app);
  await expect(app.getByRole("group", { name: "Genre" })).toBeVisible();
  await closeFilters(app);
  await app.getByRole("searchbox", { name: "Search titles and channels" }).focus();
  const link = cards(app).first().locator(".card__link");
  for (let tabs = 0; tabs < 40 && !(await link.evaluate((element) => element === document.activeElement)); tabs++) {
    await app.keyboard.press("Tab");
  }
  await expect(link).toBeFocused();
  // Read both styles from the one focused link and its own card, in a single step.
  const styles = await app.evaluate(() => {
    const focused = document.activeElement;
    const card = focused?.closest("article") ?? null;
    return {
      link: focused ? getComputedStyle(focused).outlineStyle : null,
      card: card ? getComputedStyle(card).outlineStyle : null,
    };
  });
  expect(styles.link).toBe("none");
  expect(styles.card).not.toBe("none");
  expect(styles.card).not.toBeNull();
});

async function readDownload(download: Download) {
  const path = await download.path();
  return JSON.parse(await readFile(path, "utf8")) as {
    entries: { kind: string; videos: unknown[]; removed: string[]; added: unknown[] }[];
  };
}
