import { expect } from "@playwright/test";
import {
  cardFor,
  expectFirstSummary,
  expectList,
  expectSample,
  FIXTURE_VIDEOS,
  importFromWatchLater,
  SITE,
  seeList,
  signedInTest as test,
  signIn,
  statusBox,
} from "./helpers";

const PAGE_SIZE = 5;
const GONE = FIXTURE_VIDEOS[1]; // "A longer lesson with a made-up topic"

test("the bookmarklet reads the paged list and the app shows it", async ({ page }) => {
  const app = await importFromWatchLater(page, { pageSize: PAGE_SIZE });
  expect(new URL(app.url()).hash).toBe("#import");
  await expectFirstSummary(app);
  await expect(statusBox(page)).toContainText("Done. 12 videos sent to the app");

  await seeList(app);
  await expectList(app, FIXTURE_VIDEOS);
  // The thumbnail is the local stand-in for i.ytimg.com, and it loaded.
  const thumbnail = cardFor(app, FIXTURE_VIDEOS[0].id).locator("img");
  await expect(thumbnail).toHaveJSProperty("complete", true);
  await expect(thumbnail).toHaveJSProperty("naturalWidth", 1);
});

test("the list stays after a reload and in a new page; a new browser sees the sample until it signs in as the same account", async ({
  page,
  context,
  freshContext,
  account,
}) => {
  const app = await importFromWatchLater(page, { pageSize: PAGE_SIZE });
  await seeList(app);
  await expectList(app, FIXTURE_VIDEOS);

  await app.reload();
  await expectList(app, FIXTURE_VIDEOS);

  const another = await context.newPage();
  await another.goto(`${SITE}/`);
  await expectList(another, FIXTURE_VIDEOS);

  // The list is the account's, kept by the Worker: a browser that has not signed in has none of it.
  const other = await (await freshContext()).newPage();
  await other.goto(`${SITE}/`);
  await expectSample(other);
  await signIn(other, account);
  await expectList(other, FIXTURE_VIDEOS);
});

test("importing again after a video left Watch Later removes it from the list", async ({ page }) => {
  const first = await importFromWatchLater(page, { pageSize: PAGE_SIZE });
  await seeList(first);
  await expectList(first, FIXTURE_VIDEOS);

  const second = await importFromWatchLater(page, { pageSize: PAGE_SIZE, without: GONE.id });
  await expect(second.getByText("Read 11 videos on Watch Later.")).toBeVisible();
  await expect(second.getByText("1 video no longer on Watch Later, so it was taken off your list.")).toBeVisible();
  await seeList(second);
  await expectList(
    second,
    FIXTURE_VIDEOS.filter((video) => video.id !== GONE.id),
  );
  await expect(cardFor(second, GONE.id)).toHaveCount(0);
});
