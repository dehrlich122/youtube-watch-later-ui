// The account (M3): an address Google vouches for but the Worker does not allow, and what the browser-only version
// left in local storage.
import { readFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";
import { GOOGLE_SCRIPT_URL, googleStubScript, SIGN_IN_BUTTON } from "./googleStub";
import { cards, expectSample, SITE, signedInTest, test } from "./helpers";
import { STANDIN_PORT } from "./playwright.config";

const OLD_LIST = '{"schema":1,"library":{"invented":"an old list, saved by the earlier version"}}';
const OLD_LOG = '{"version":1,"entries":[{"invented":"an old import log"}]}';
const FROM_THE_EARLIER_VERSION = "From the earlier version";

test("an account that is not on the allowlist is refused, sees no list, and the page still works signed out", async ({ page }) => {
  // A credential Google would give for an address the Worker does not allow (the stand-in signs it; only the Worker's
  // allowlist says no).
  const email = "e2e-not-allowed@example.com";
  const { credential } = (await (await fetch(`http://127.0.0.1:${STANDIN_PORT}/credential?email=${email}`)).json()) as { credential: string };
  await page.context().route(GOOGLE_SCRIPT_URL, (route) =>
    route.fulfill({ contentType: "text/javascript", body: googleStubScript(credential) }),
  );
  await page.goto(`${SITE}/`);
  await page.getByRole("button", { name: SIGN_IN_BUTTON }).click();

  await expect(page.getByText("This Google account does not have access to this list.")).toBeVisible();
  // Not signed in: no address in the header, no "Sign out", the button to try another account is still there, and
  // the page is the sample with no card marked or markable.
  await expect(page.getByText(email)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: SIGN_IN_BUTTON })).toBeVisible();
  await expectSample(page);
  await expect(cards(page).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Mark watched/ })).toHaveCount(0);

  // The refusal kept nothing: a reload is the sample, and the Import page says to sign in.
  await page.reload();
  await expectSample(page);
  await page.getByRole("link", { name: "Import", exact: true }).click();
  await expect(page.getByText("Sign in to see your list.")).toBeVisible();
  await expect(page.getByText(email)).toHaveCount(0);

  // And the page works: search narrows the sample.
  await page.getByRole("link", { name: "Back to the list" }).click();
  const before = await cards(page).count();
  await page.getByRole("searchbox", { name: "Search titles and channels" }).fill("zzzz no such video");
  await expect(cards(page)).toHaveCount(0);
  expect(before).toBeGreaterThan(0);
});

/** Puts what the earlier version kept into this site's local storage; `null` leaves a key out. */
async function putOldData(page: Page, list: string | null, log: string | null): Promise<void> {
  await page.evaluate(
    ([oldList, oldLog]) => {
      window.localStorage.removeItem("wlo.library");
      window.localStorage.removeItem("wlo.importLog");
      if (oldList !== null) window.localStorage.setItem("wlo.library", oldList);
      if (oldLog !== null) window.localStorage.setItem("wlo.importLog", oldLog);
      window.localStorage.setItem("wlo.other", "a key that is not the earlier version's");
    },
    [list, log],
  );
}

async function storedKeys(page: Page): Promise<(string | null)[]> {
  return page.evaluate(() => ["wlo.library", "wlo.importLog", "wlo.other"].map((key) => window.localStorage.getItem(key)));
}

async function downloadedText(page: Page, button: string): Promise<{ name: string; text: string }> {
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: button }).click()]);
  return { name: download.suggestedFilename(), text: await readFile(await download.path(), "utf8") };
}

signedInTest("the earlier version's list and log are offered as downloads, removed after a question, and then gone", async ({ page }) => {
  await putOldData(page, OLD_LIST, OLD_LOG);
  await page.getByRole("link", { name: "Import", exact: true }).click();
  const block = page.locator('[aria-labelledby="import-old"]');
  await expect(block.getByRole("heading", { name: FROM_THE_EARLIER_VERSION })).toBeVisible();

  // Each downloads the text as the earlier version stored it.
  const list = await downloadedText(page, "Download the old list");
  expect(list.name).toMatch(/^watch-later-old-list-\d{4}-\d{2}-\d{2}\.json$/);
  expect(list.text).toBe(OLD_LIST);
  const log = await downloadedText(page, "Download the old import log");
  expect(log.name).toMatch(/^watch-later-old-import-log-\d{4}-\d{2}-\d{2}\.json$/);
  expect(log.text).toBe(OLD_LOG);

  // Removing asks first; "Keep them" leaves everything as it was.
  await block.getByRole("button", { name: "Remove them from this browser" }).click();
  await expect(block.getByText("Remove them from this browser?")).toBeVisible();
  expect(await storedKeys(page)).toEqual([OLD_LIST, OLD_LOG, "a key that is not the earlier version's"]);
  await block.getByRole("button", { name: "Keep them" }).click();
  await expect(block.getByRole("button", { name: "Remove them from this browser" })).toBeVisible();
  expect(await storedKeys(page)).toEqual([OLD_LIST, OLD_LOG, "a key that is not the earlier version's"]);

  // "Yes" removes both and nothing else: the page says so, and offers nothing more to download or remove.
  await block.getByRole("button", { name: "Remove them from this browser" }).click();
  await block.getByRole("button", { name: "Yes, remove them" }).click();
  await expect(block.getByText("The old list and import log were removed from this browser.")).toBeVisible();
  await expect(block.getByRole("button")).toHaveCount(0);
  expect(await storedKeys(page)).toEqual([null, null, "a key that is not the earlier version's"]);

  // On the next visit there is no block at all, and the account is still signed in with its (empty) list.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Your list" })).toBeVisible();
  await expect(page.getByRole("heading", { name: FROM_THE_EARLIER_VERSION })).toHaveCount(0);
});

test("with only the earlier list in the browser the block offers only that, and with neither key there is no block", async ({ page }) => {
  await page.goto(`${SITE}/#import`);
  await expect(page.getByRole("heading", { name: "Your list" })).toBeVisible();
  await expect(page.getByRole("heading", { name: FROM_THE_EARLIER_VERSION })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove them from this browser" })).toHaveCount(0);

  await putOldData(page, OLD_LIST, null);
  await page.reload();
  await expect(page.getByRole("heading", { name: FROM_THE_EARLIER_VERSION })).toBeVisible();
  await expect(page.getByRole("button", { name: "Download the old list" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Download the old import log" })).toHaveCount(0);
});
