import { expect, type Page } from "@playwright/test";
import { cardFor, cards, expectList, FIXTURE_VIDEOS, signedInTest as test, signIn } from "./helpers";
import { cardButton, closeFilters, importedList, markLine, markSaved, openFilters } from "./steps";

const VIDEO = FIXTURE_VIDEOS[0];
const OTHERS = FIXTURE_VIDEOS.slice(1);

/** Reloads with no copy kept in this browser, so what the page shows afterwards is only what the Worker says. */
async function reloadFromWorker(app: Page): Promise<void> {
  await app.evaluate(() => window.localStorage.removeItem("wlo.copy"));
  await app.reload();
}

test("a video marked watched on one device is out of the default view on the other, and shows under Show watched", async ({
  page,
  account,
  freshContext,
}) => {
  const app = await importedList(page);
  const second = await (await freshContext()).newPage();
  await signIn(second, account);
  await expectList(second, FIXTURE_VIDEOS);

  await markSaved(app, VIDEO, "Mark watched");

  await second.reload();
  await expectList(second, OTHERS);
  await openFilters(second);
  await second.getByLabel("Show watched").check();
  await closeFilters(second);
  await expect(cards(second)).toHaveCount(FIXTURE_VIDEOS.length);
  await expect(cardButton(second, VIDEO, "Mark not watched")).toBeVisible();
  await expect(cardFor(second, VIDEO.id).getByText("Watched", { exact: true })).toBeVisible();
});

test("a video marked hidden on one device is out of the default view on the other, and shows under Show hidden", async ({
  page,
  account,
  freshContext,
}) => {
  const app = await importedList(page);
  const second = await (await freshContext()).newPage();
  await signIn(second, account);
  await expectList(second, FIXTURE_VIDEOS);

  await markSaved(app, VIDEO, "Hide");

  await second.reload();
  await expectList(second, OTHERS);
  await openFilters(second);
  await second.getByLabel("Show hidden").check();
  await closeFilters(second);
  await expect(cards(second)).toHaveCount(FIXTURE_VIDEOS.length);
  await expect(cardButton(second, VIDEO, "Unhide")).toBeVisible();
  await expect(cardFor(second, VIDEO.id).getByText("Hidden", { exact: true })).toBeVisible();
});

test("Watched takes the card out of the default view, Undo brings it back, and a mark survives a reload", async ({ page }) => {
  const app = await importedList(page);

  await markSaved(app, VIDEO, "Mark watched");
  await expect(cardFor(app, VIDEO.id)).toHaveCount(0);
  await expect(cards(app)).toHaveCount(OTHERS.length);
  const line = markLine(app, `Marked watched: ${VIDEO.title}.`);
  await expect(line).toBeVisible();

  await line.getByRole("button", { name: "Undo" }).click();
  await expect(markLine(app, "Marked watched")).toHaveCount(0);
  await expectList(app, FIXTURE_VIDEOS);

  // Again, and this time it is kept: after a reload with nothing but the Worker to ask, it is still out of the view.
  await markSaved(app, VIDEO, "Mark watched");
  await reloadFromWorker(app);
  await expectList(app, OTHERS);
  await openFilters(app);
  await app.getByLabel("Show watched").check();
  await closeFilters(app);
  await expect(cardButton(app, VIDEO, "Mark not watched")).toBeVisible();

  // "Not watched" takes it back, and that is kept too.
  await markSaved(app, VIDEO, "Mark not watched");
  await expect(markLine(app, `Marked not watched: ${VIDEO.title}.`)).toBeVisible();
  await reloadFromWorker(app);
  await expectList(app, FIXTURE_VIDEOS);
});

test("Hide takes the card out of the default view, Undo brings it back, Unhide shows it again, and a mark survives a reload", async ({
  page,
}) => {
  const app = await importedList(page);

  await markSaved(app, VIDEO, "Hide");
  await expect(cardFor(app, VIDEO.id)).toHaveCount(0);
  await expect(cards(app)).toHaveCount(OTHERS.length);
  const line = markLine(app, `Hidden: ${VIDEO.title}.`);
  await expect(line).toBeVisible();

  await line.getByRole("button", { name: "Undo" }).click();
  await expect(markLine(app, "Hidden")).toHaveCount(0);
  await expectList(app, FIXTURE_VIDEOS);

  await markSaved(app, VIDEO, "Hide");
  await reloadFromWorker(app);
  await expectList(app, OTHERS);
  await openFilters(app);
  await app.getByLabel("Show hidden").check();
  await closeFilters(app);
  await expect(cardButton(app, VIDEO, "Unhide")).toBeVisible();

  await markSaved(app, VIDEO, "Unhide");
  await expect(markLine(app, `Shown again: ${VIDEO.title}.`)).toBeVisible();
  await reloadFromWorker(app);
  await expectList(app, FIXTURE_VIDEOS);
});
