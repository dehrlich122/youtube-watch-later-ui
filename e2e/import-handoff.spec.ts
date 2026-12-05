import { expect } from "@playwright/test";
import {
  expectFirstSummary,
  expectList,
  FIXTURE,
  FIXTURE_VIDEOS,
  openWatchLater,
  runBookmarklet,
  runBookmarkletWithoutTab,
  SITE,
  seeList,
  statusBox,
  test,
  waitForImported,
} from "./helpers";

const IMPORT_PAGE = `${SITE}/#import`;
const IMPORT_HEADING = "Import your Watch Later list";

// A list the validator accepts, made by hand: one video.
const HAND_MADE_LIST = {
  type: "wlo:list",
  payload: {
    version: 1,
    exportedAt: "2026-01-01T00:00:00.000Z",
    bookmarkletVersion: "hand-made",
    pagePath: "/playlist?list=WL",
    scrapeMs: 1,
    hiddenUnavailableCount: 0,
    videos: [{ id: "fxtAAAAAA01", title: "Hand-made", position: 1, unavailable: false }],
  },
};

// M3-7: needs the Worker; the app no longer imports without one.
test.fixme("a list posted by a page that is not under youtube.com imports nothing, and the same list from youtube.com does", async ({
  page,
  context,
}) => {
  // The stranger is the fixture on its own 127.0.0.1 address; it opens the Import page and keeps the window.
  await page.goto(FIXTURE);
  const opened = page.waitForEvent("popup");
  await page.evaluate((url) => {
    (window as unknown as { app: Window | null }).app = window.open(url);
  }, IMPORT_PAGE);
  const app = await opened;
  await expect(app.getByRole("heading", { name: "Import your Watch Later list", level: 1 })).toBeVisible();

  // A message the page accepts, to know its listener is on, and again afterwards to know the stranger's were dealt with.
  const progress = (loaded: number) =>
    app.evaluate((count) => {
      const data = { type: "wlo:progress", loaded: count };
      window.dispatchEvent(new MessageEvent("message", { data, origin: "https://www.youtube.com" }));
    }, loaded);
  await expect(async () => {
    await progress(1);
    await expect(app.getByText("Reading your list: 1", { exact: true })).toBeVisible({ timeout: 500 });
  }).toPass();

  await page.evaluate(
    ({ list, origin }) => {
      const target = (window as unknown as { app: Window }).app;
      target.postMessage({ type: "wlo:progress", loaded: 99 }, origin);
      target.postMessage(list, origin);
      target.postMessage({ type: "wlo:error", message: "Pretending to be the bookmarklet" }, origin);
    },
    { list: HAND_MADE_LIST, origin: SITE },
  );
  await progress(2);
  await expect(app.getByText("Reading your list: 2", { exact: true })).toBeVisible();

  await expect(app.getByRole("heading", { level: 2, name: /imported|not read|not saved|could not be read/ })).toHaveCount(0);
  await expect(app.getByText("No list has been imported in this browser yet.")).toBeVisible();
  expect(await app.evaluate(() => localStorage.length)).toBe(0);

  // The same message from youtube.com, after the same handshake the bookmarklet uses, is taken.
  const youtube = await context.newPage();
  await openWatchLater(youtube);
  const [accepting] = await Promise.all([
    youtube.waitForEvent("popup"),
    youtube.evaluate(
      ({ url, list }) =>
        new Promise<void>((resolve) => {
          const tab = window.open(url);
          window.addEventListener("message", (event) => {
            if (event.data?.type !== "wlo:ready") return;
            tab?.postMessage(list, new URL(url).origin);
            resolve();
          });
        }),
      { url: IMPORT_PAGE, list: HAND_MADE_LIST },
    ),
  ]);
  await waitForImported(accepting);
  await expect(accepting.getByText("Read 1 video on Watch Later. Your list is ready.")).toBeVisible();
});

// M3-7: needs the Worker; the app no longer imports without one.
test.fixme("when the new tab is blocked the bookmarklet copies the list, and pasting it imports the same list", async ({
  page,
  context,
}) => {
  await openWatchLater(page, 5);
  await runBookmarkletWithoutTab(page);
  const box = statusBox(page);
  await expect(box).toContainText("The app could not be opened in a new tab", { timeout: 30_000 });
  await box.getByRole("button", { name: "Copy the list" }).click();
  await expect(box).toContainText("Copied.");

  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(JSON.parse(clipboard).videos).toHaveLength(FIXTURE_VIDEOS.length);

  const app = await context.newPage();
  await app.goto(IMPORT_PAGE);
  await app.getByLabel("Copied list").press("ControlOrMeta+V");
  await app.getByRole("button", { name: "Import pasted list" }).click();
  await waitForImported(app);
  await expectFirstSummary(app);
  await seeList(app);
  await expectList(app, FIXTURE_VIDEOS);
});

// M3-7: needs the Worker; the app no longer imports without one.
test.fixme("Rb3: the app tab is sent back to the list while the bookmarklet is still reading, and the import completes there", async ({
  page,
}) => {
  // A few rows at a time, so the scroll lasts a couple of seconds and the app tab can leave while it runs.
  await openWatchLater(page, 3);
  const app = await runBookmarklet(page);
  await expect(app.getByRole("heading", { name: IMPORT_HEADING, level: 1 })).toBeVisible();

  // The Import page is gone; the app is still listening, so the list is taken while the list page shows.
  await app.evaluate(() => {
    window.location.hash = "";
  });
  await expect(app.getByRole("heading", { name: IMPORT_HEADING, level: 1 })).toHaveCount(0);
  await expect(statusBox(page)).toContainText("Done. 12 videos sent to the app", { timeout: 30_000 });
  await expectList(app, FIXTURE_VIDEOS);

  // The Import page, opened afterwards, has the summary of that import.
  await app.getByRole("link", { name: "Import", exact: true }).click();
  await waitForImported(app);
  await expectFirstSummary(app);
});

test("Ra5: the page holds youtube.com's Trusted Types policy, so a markup string assigned in it throws", async ({
  page,
}) => {
  await openWatchLater(page);
  const outcome = await page.evaluate(() => {
    try {
      document.body.innerHTML = "<b>from a string</b>";
      return "no error";
    } catch (error) {
      return (error as Error).name;
    }
  });
  expect(outcome).toBe("TypeError");
});
