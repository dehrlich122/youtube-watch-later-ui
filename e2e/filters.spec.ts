// M5: the filters behind a "Filters" button, in a <dialog>. Measured in Chromium at a phone width (a sheet from the
// bottom) and at the desktop width (a drawer on the right), on the sample list the site opens on when signed out.
import { expect, type Locator, type Page } from "@playwright/test";
import { cards, SITE, test } from "./helpers";
import { activeRow, closeFilters, filtersButton, groupsOnPage, openFilters, settled } from "./steps";

const PHONE = { width: 390, height: 844 };
const SHOW_BUTTON = /^Show \d+ videos?$/;

const HISTORY = /^History/;
const FOOD = /^Food & Cooking/;
const FIVE_TO_TWENTY = /^5–20/;

/** A chip of one row of the panel (Genre, Length) by the start of its name. */
function chip(dialog: Locator, row: "Genre" | "Length", name: RegExp): Locator {
  return dialog.getByRole("group", { name: row }).getByRole("button", { name });
}

async function open(page: Page): Promise<Page> {
  await page.goto(SITE);
  await expect(cards(page).first()).toBeVisible();
  return page;
}

/** History, Food & Cooking and 5–20 on, panel closed again. */
async function threeOn(app: Page): Promise<void> {
  const dialog = await openFilters(app);
  await chip(dialog, "Genre", HISTORY).click();
  await chip(dialog, "Genre", FOOD).click();
  await chip(dialog, "Length", FIVE_TO_TWENTY).click();
  await closeFilters(app);
  await expect(filtersButton(app)).toHaveText("Filters (3)");
}

/** The first number in a text ("Show 12 videos", "12 videos · 1 h 5 min"). */
function firstNumber(text: string | null): number {
  return Number.parseInt(/\d+/.exec(text ?? "")?.[0] ?? "NaN", 10);
}

/** Waits until the header's count and the number on the panel's last button agree, and returns it. */
async function agreedCount(app: Page, dialog: Locator): Promise<number> {
  const show = dialog.getByRole("button", { name: SHOW_BUTTON });
  await expect
    .poll(async () => firstNumber(await app.locator(".header__totals").textContent()) === firstNumber(await show.textContent()))
    .toBe(true);
  return firstNumber(await show.textContent());
}

/** The values of one parameter of the address bar. */
function query(app: Page, name: string): string[] {
  return new URL(app.url()).searchParams.getAll(name);
}

function overlapVertically(a: { y: number; height: number }, b: { y: number; height: number }): boolean {
  return a.y < b.y + b.height && b.y < a.y + a.height;
}

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (found === null) throw new Error("no box: the element is not shown");
  return found;
}

const noSidewaysScroll = (app: Page) => app.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
/** The text of every card, in the order shown. */
const cardTexts = (app: Page) => cards(app).evaluateAll((articles) => articles.map((article) => article.textContent ?? ""));
const searchBox =(app: Page) => app.getByRole("searchbox", { name: "Search titles and channels" });

test.describe("on a phone", () => {
  test.use({ viewport: PHONE });

  test("closed, the search box and Filters share a row, no filter is on the page and the list starts on the first screen", async ({ page }) => {
    const app = await open(page);
    expect(overlapVertically(await box(searchBox(app)), await box(filtersButton(app)))).toBe(true);
    await expect(app.getByRole("group", { name: "Genre" })).toHaveCount(0);
    await expect(app.getByRole("checkbox", { name: "Show watched" })).toHaveCount(0);
    await expect(app.getByLabel("Group by")).toHaveCount(0);
    expect((await box(cards(app).first())).y).toBeLessThan(PHONE.height);
    expect(await noSidewaysScroll(app)).toBe(true);
  });

  test("at 360 px wide the page still has no sideways scroll and the toolbar stays on one row", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    const app = await open(page);
    expect(overlapVertically(await box(searchBox(app)), await box(filtersButton(app)))).toBe(true);
    expect(await noSidewaysScroll(app)).toBe(true);
    await threeOn(app);
    expect(await noSidewaysScroll(app)).toBe(true);
  });

  test("open, the sheet fills the width, sits on the bottom edge, stays under 90% of the height and keeps its last row in view", async ({ page }) => {
    const app = await open(page);
    // The scrollbar's reserved gutter is the browser's, so the panel ends where the page does. The root's box, not clientWidth: clientWidth counts the reserved gutter.
    const pageWidth = await app.evaluate(() => document.documentElement.getBoundingClientRect().width);
    const dialog = await openFilters(app);
    await settled(dialog);
    const sheet = await box(dialog);
    expect(Math.abs(sheet.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(sheet.width - pageWidth)).toBeLessThanOrEqual(1);
    const closeBox = await box(dialog.getByRole("button", { name: "Close filters" }));
    expect(closeBox.x + closeBox.width).toBeLessThanOrEqual(pageWidth - 8);
    expect(Math.abs(sheet.y + sheet.height - PHONE.height)).toBeLessThanOrEqual(1);
    expect(sheet.height).toBeLessThanOrEqual(PHONE.height * 0.9 + 1);

    const body = dialog.locator(".sheet__body");
    // The panel is longer than the sheet, so it has to scroll inside itself for this check to mean anything.
    expect(await body.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
    await body.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    for (const control of [dialog.getByRole("button", { name: SHOW_BUTTON }), dialog.getByRole("button", { name: "Close filters" })]) {
      const found = await box(control);
      expect(found.y).toBeGreaterThanOrEqual(0);
      expect(found.y + found.height).toBeLessThanOrEqual(PHONE.height);
    }
  });

  test("opening puts the cursor on Close filters, the backdrop is the dark one and a drag in the body stays in it", async ({ page }) => {
    const app = await open(page);
    const dialog = await openFilters(app);
    await expect(dialog.getByRole("button", { name: "Close filters" })).toBeFocused();
    expect(await dialog.evaluate((element) => getComputedStyle(element, "::backdrop").backgroundColor)).toBe("rgba(0, 0, 0, 0.4)");
    expect(await dialog.locator(".sheet__body").evaluate((element) => getComputedStyle(element).overscrollBehaviorY)).toBe("contain");
  });

  test("while the panel is open the page behind does not scroll, and it scrolls again once closed", async ({ page }) => {
    const app = await open(page);
    await app.evaluate(() => window.scrollTo(0, 150));
    const before = await app.evaluate(() => window.scrollY);
    expect(before).toBeGreaterThan(0);
    await openFilters(app);
    await app.mouse.move(PHONE.width / 2, 20);
    await app.mouse.wheel(0, 400);
    // Two frames: long enough for a scroll that was going to happen to have happened.
    await app.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    expect(await app.evaluate(() => window.scrollY)).toBe(before);
    await closeFilters(app);
    await app.mouse.move(PHONE.width / 2, 400);
    await app.mouse.wheel(0, 400);
    await expect.poll(() => app.evaluate(() => window.scrollY)).toBeGreaterThan(before);
  });

  test("choosing applies at once, and closing leaves the count on the button and one chip per choice", async ({ page }) => {
    const app = await open(page);
    const dialog = await openFilters(app);
    const total = await agreedCount(app, dialog);

    await chip(dialog, "Genre", HISTORY).click();
    const history = await agreedCount(app, dialog);
    expect(history).toBeLessThan(total);
    expect(query(app, "genre")).toEqual(["History"]);

    await chip(dialog, "Genre", FOOD).click();
    expect(await agreedCount(app, dialog)).toBeGreaterThan(history);
    expect(query(app, "genre")).toEqual(["History", "Food & Cooking"]);

    await chip(dialog, "Length", FIVE_TO_TWENTY).click();
    await agreedCount(app, dialog);
    expect(query(app, "length")).toEqual(["5-20"]);

    await closeFilters(app);
    await expect(filtersButton(app)).toHaveText("Filters (3)");
    const row = activeRow(app);
    await expect(row.locator(".chip__name")).toHaveText(["History", "Food & Cooking", "5–20"]);
    await expect(row.getByRole("button", { name: "Clear all" })).toBeVisible();
  });

  test("a chip's × removes only that filter and Clear all removes the rest", async ({ page }) => {
    const app = await open(page);
    await threeOn(app);
    const row = activeRow(app);
    await row.getByRole("button", { name: "Remove filter History" }).click();
    await expect(filtersButton(app)).toHaveText("Filters (2)");
    await expect(row.locator(".chip__name")).toHaveText(["Food & Cooking", "5–20"]);
    expect(query(app, "genre")).toEqual(["Food & Cooking"]);
    expect(query(app, "length")).toEqual(["5-20"]);

    await row.getByRole("button", { name: "Clear all" }).click();
    await expect(row).toHaveCount(0);
    await expect(filtersButton(app)).toHaveText("Filters");
    expect(new URL(app.url()).search).toBe("");
  });

  const ways: { name: string; close: (app: Page, dialog: Locator) => Promise<void> }[] = [
    { name: "the Show button", close: (_app, dialog) => dialog.getByRole("button", { name: SHOW_BUTTON }).click() },
    { name: "the close button", close: (_app, dialog) => dialog.getByRole("button", { name: "Close filters" }).click() },
    { name: "the Esc key", close: (app) => app.keyboard.press("Escape") },
    { name: "a press on the backdrop", close: (app) => app.mouse.click(PHONE.width / 2, 20) },
  ];
  for (const way of ways) {
    test(`closing with ${way.name} keeps the choice and puts the cursor back on Filters`, async ({ page }) => {
      const app = await open(page);
      const dialog = await openFilters(app);
      await chip(dialog, "Genre", HISTORY).click();
      await way.close(app, dialog);
      await expect(dialog).toBeHidden();
      expect(query(app, "genre")).toEqual(["History"]);
      await expect(filtersButton(app)).toHaveText("Filters (1)");
      await expect(filtersButton(app)).toBeFocused();
    });
  }

  test("with the panel open the page behind cannot take the cursor, and Tab never leaves the panel", async ({ page }) => {
    const app = await open(page);
    const dialog = await openFilters(app);
    const tookFocus = await searchBox(app).evaluate((element) => {
      (element as HTMLElement).focus();
      return document.activeElement === element;
    });
    expect(tookFocus).toBe(false);
    const controls = await dialog.locator("button, select, input").count();
    for (let presses = 1; presses <= controls + 6; presses++) {
      await app.keyboard.press("Tab");
      const inside = await app.evaluate(() => document.activeElement === document.body || document.activeElement?.closest("dialog") != null);
      expect(inside, `after Tab number ${presses}`).toBe(true);
    }
  });

  test("after a reload the panel is closed and the filters are still on", async ({ page }) => {
    const app = await open(page);
    await threeOn(app);
    await app.reload();
    await expect(cards(app).first()).toBeVisible();
    await expect(app.getByRole("dialog", { name: "Filters" })).toBeHidden();
    await expect(filtersButton(app)).toHaveText("Filters (3)");
    await expect(activeRow(app).locator(".chip__name")).toHaveText(["History", "Food & Cooking", "5–20"]);
  });

  test("filtered down to nothing, the last button says Show 0 videos and Clear filters brings the cards back", async ({ page }) => {
    const app = await open(page);
    await searchBox(app).fill("Quanta");
    const dialog = await openFilters(app);
    await chip(dialog, "Genre", HISTORY).click();
    await expect(dialog.getByRole("button", { name: "Show 0 videos" })).toBeVisible();
    await closeFilters(app);
    await expect(app.getByText("Nothing matches these filters")).toBeVisible();
    await app.getByRole("button", { name: "Clear filters" }).click();
    await expect(cards(app).first()).toBeVisible();
    await expect(activeRow(app)).toHaveCount(0);
    await expect(filtersButton(app)).toHaveText("Filters");
  });
});

test.describe("on a wide screen", () => {
  test("open, the drawer is the full height on the right and the list stays visible beside it", async ({ page }) => {
    const app = await open(page);
    const view = app.viewportSize();
    if (view === null) throw new Error("no viewport");
    // The scrollbar's reserved gutter is the browser's, so the panel ends where the page does. The root's box, not clientWidth: clientWidth counts the reserved gutter.
    const pageWidth = await app.evaluate(() => document.documentElement.getBoundingClientRect().width);
    const dialog = await openFilters(app);
    await settled(dialog);
    const drawer = await box(dialog);
    expect(Math.abs(drawer.x + drawer.width - pageWidth)).toBeLessThanOrEqual(1);
    const closeBox = await box(dialog.getByRole("button", { name: "Close filters" }));
    expect(closeBox.x + closeBox.width).toBeLessThanOrEqual(pageWidth - 8);
    expect(Math.abs(drawer.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(drawer.height - view.height)).toBeLessThanOrEqual(1);
    expect(drawer.width).toBeLessThan(pageWidth / 2);
    const first = await box(cards(app).first());
    expect(first.x + first.width).toBeLessThanOrEqual(drawer.x);

    const header = app.locator(".header__totals");
    const before = await header.textContent();
    await chip(dialog, "Genre", HISTORY).click();
    await expect(header).not.toHaveText(before ?? "");
    await expect(dialog).toBeVisible();
  });

  test("opening puts the cursor on Close filters, keeps the list where it was and lightens the backdrop", async ({ page }) => {
    const app = await open(page);
    expect(await app.evaluate(() => getComputedStyle(document.documentElement).scrollbarGutter)).toBe("stable");
    const before = (await box(cards(app).first())).x;
    const dialog = await openFilters(app);
    await settled(dialog);
    await expect(dialog.getByRole("button", { name: "Close filters" })).toBeFocused();
    expect((await box(cards(app).first())).x).toBe(before);
    expect(await dialog.evaluate((element) => getComputedStyle(element, "::backdrop").backgroundColor)).toBe("rgba(0, 0, 0, 0.12)");
    expect(await dialog.locator(".sheet__body").evaluate((element) => getComputedStyle(element).overscrollBehaviorY)).toBe("contain");
  });

  test("Esc closes the drawer and the cursor goes back to Filters; Group by and Sort work from it", async ({ page }) => {
    const app = await open(page);
    const dialog = await openFilters(app);
    await app.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(filtersButton(app)).toBeFocused();

    const firstGroups = (await groupsOnPage(app)).map((group) => group.label);
    const firstCards = await cardTexts(app);
    await openFilters(app);
    await expect(dialog.getByRole("heading", { name: "View" })).toBeVisible();
    await dialog.getByLabel("Group by").selectOption({ label: "Channel" });
    await dialog.getByLabel("Sort").selectOption({ label: "Shortest" });
    await closeFilters(app);
    expect((await groupsOnPage(app)).map((group) => group.label)).not.toEqual(firstGroups);
    expect(await cardTexts(app)).not.toEqual(firstCards);
    expect(query(app, "group")).toEqual(["channel"]);
    expect(query(app, "sort")).toEqual(["shortest"]);
  });
});
