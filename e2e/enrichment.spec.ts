// Details from YouTube (M3): "Getting details" counting up, what the page does with them, a video YouTube does not
// know, and the import log's YouTube fields. The stand-in answers for every id the same way every time (and, for the
// ids `standin.mjs` names, differently), and `standInDetails` asks it what it said.
import { expect } from "@playwright/test";
import { LOGGED_DETAIL_FIELDS } from "../shared/src/youtube";
import { cardFor, cards, expectList, FIXTURE_VIDEOS, importFromWatchLater, seeList, signedInTest as test } from "./helpers";
import { cardIds, closeFilters, copiedVideos, openFilters, readJsonDownload, type StandInItem, standInDetails, waitForDetails } from "./steps";

const IDS = FIXTURE_VIDEOS.map((video) => video.id);

test("Getting details counts up and ends, and the page keeps what YouTube said about each video", async ({ page }) => {
  // One row is renamed to an id the stand-in answers slowly, so the count can be seen before it finishes.
  const app = await importFromWatchLater(page, { rename: [FIXTURE_VIDEOS[4].id, "fxtSLOW0001"] });
  await expect(app.getByText(`Getting details: 0 of ${FIXTURE_VIDEOS.length}`)).toBeVisible();
  await waitForDetails(app);
  await expect(app.getByText(/^Getting details/)).toHaveCount(0);

  // The page holds YouTube's upload date and views for every video, as the stand-in said them. No card shows either
  // (a card is the length, the title and the channel), so the page's copy of the list is where they can be read.
  const expected = await standInDetails([...IDS.filter((id) => id !== FIXTURE_VIDEOS[4].id), "fxtSLOW0001"]);
  const videos = await copiedVideos(app);
  expect(videos).toHaveLength(FIXTURE_VIDEOS.length);
  for (const video of videos) {
    const said = expected.get(video.id);
    expect(said, `the stand-in knows ${video.id}`).toBeDefined();
    expect(video.enrichment).toBe("found");
    expect(video.uploadedAt).toBe(said?.snippet.publishedAt);
    expect(video.viewCount).toBe(Number(said?.statistics.viewCount));
  }
  await seeList(app);
  await expect(cards(app)).toHaveCount(FIXTURE_VIDEOS.length);
});

test("sorting by upload date orders the cards by the dates YouTube gave", async ({ page }) => {
  const app = await importFromWatchLater(page);
  // Before its details arrive the list has no upload date, so there is no such sort to choose.
  await waitForDetails(app);
  await seeList(app);
  await expectList(app, FIXTURE_VIDEOS);

  const expected = await standInDetails(IDS);
  const dates = new Map([...expected].map(([id, item]) => [id, item.snippet.publishedAt]));
  expect(new Set(dates.values()).size, "the stand-in gives every fixture video its own date").toBe(IDS.length);
  const byDate = (newestFirst: boolean) =>
    [...IDS].sort((a, b) => (newestFirst ? -1 : 1) * (dates.get(a) ?? "").localeCompare(dates.get(b) ?? ""));

  // One flat grid, so the order on the page is the sort's.
  await openFilters(app);
  await app.getByLabel("Group by").selectOption({ label: "None" });
  const sort = app.getByLabel("Sort");
  await expect(sort.locator('option[value="uploaded-newest"]')).toHaveText("Newest upload");

  await sort.selectOption({ label: "Newest upload" });
  await expect.poll(() => cardIds(app)).toEqual(byDate(true));
  await sort.selectOption({ label: "Oldest upload" });
  await expect.poll(() => cardIds(app)).toEqual(byDate(false));
  await closeFilters(app);
});

test("a video YouTube does not know is taken off the list, and the import still finishes", async ({ page }) => {
  const [unknown, rest] = [FIXTURE_VIDEOS[4], FIXTURE_VIDEOS.filter((_, index) => index !== 4)];
  const app = await importFromWatchLater(page, { rename: [unknown.id, "fxtGONE0001"] });
  // The import itself reported what the bookmarklet read: all 12.
  await expect(app.getByText("Read 12 videos on Watch Later. Your list is ready.")).toBeVisible();

  await waitForDetails(app);
  // Then the list is shown as for a private or deleted video: not counted and not shown.
  await expect(app.getByText("It holds 11 videos.")).toBeVisible();
  await seeList(app);
  await expectList(app, rest);
  await expect(cardFor(app, "fxtGONE0001")).toHaveCount(0);
  await expect(cardFor(app, unknown.id)).toHaveCount(0);

  const stored = (await copiedVideos(app)).find((video) => video.id === "fxtGONE0001");
  expect(stored?.enrichment).toBe("not-found");
});

test("the import log carries YouTube's fields for every video, as the stand-in gave them", async ({ page }) => {
  const app = await importFromWatchLater(page);
  await waitForDetails(app);

  const [download] = await Promise.all([
    app.waitForEvent("download"),
    app.getByRole("button", { name: "Download import log" }).click(),
  ]);
  const log = await readJsonDownload<{ entries: { kind: string; videos: ({ id: string } & Record<string, unknown>)[] }[] }>(download);
  expect(log.entries).toHaveLength(1);
  const [entry] = log.entries;
  expect(entry.kind).toBe("full");
  expect(entry.videos.map((video) => video.id)).toEqual(IDS);

  // What each logged field is in YouTube's answer. A field added to LOGGED_DETAIL_FIELDS fails to compile until it is here.
  const fromYouTube: Record<(typeof LOGGED_DETAIL_FIELDS)[number], (item: StandInItem) => unknown> = {
    uploadedAt: (item) => item.snippet.publishedAt,
    categoryId: (item) => item.snippet.categoryId,
    tags: (item) => item.snippet.tags,
    topicCategories: (item) => item.topicDetails.topicCategories,
    language: (item) => item.snippet.defaultAudioLanguage,
    viewCount: (item) => Number(item.statistics.viewCount),
  };
  const expected = await standInDetails(IDS);
  for (const video of entry.videos) {
    const item = expected.get(video.id);
    expect(item, `the stand-in knows ${video.id}`).toBeDefined();
    for (const field of LOGGED_DETAIL_FIELDS) {
      expect(video[field], `${video.id}: ${field}`).toEqual(item && fromYouTube[field](item));
    }
  }
});
