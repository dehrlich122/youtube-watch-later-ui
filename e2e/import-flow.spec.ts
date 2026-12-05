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
  statusBox,
  test,
} from "./helpers";

const PAGE_SIZE = 5;
const GONE = FIXTURE_VIDEOS[1]; // "A longer lesson with a made-up topic"

// M3-7: needs the Worker; the app no longer imports without one.
test.fixme("the bookmarklet reads the paged list and the app shows it", async ({ page }) => {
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

// M3-7: needs the Worker; the app no longer imports without one.
test.fixme("the list stays after a reload, in a new page, and is not seen from a new browser context", async ({
  page,
  context,
  freshContext,
}) => {
  const app = await importFromWatchLater(page, { pageSize: PAGE_SIZE });
  await seeList(app);
  await expectList(app, FIXTURE_VIDEOS);

  await app.reload();
  await expectList(app, FIXTURE_VIDEOS);

  const another = await context.newPage();
  await another.goto(`${SITE}/`);
  await expectList(another, FIXTURE_VIDEOS);

  const other = await (await freshContext()).newPage();
  await other.goto(`${SITE}/`);
  await expectSample(other);
});

// M3-7: needs the Worker; the app no longer imports without one.
test.fixme("importing again after a video left Watch Later removes it from the list", async ({ page }) => {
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
