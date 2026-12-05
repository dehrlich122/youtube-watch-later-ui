import { expect } from "@playwright/test";
import { cards, expectList, FIXTURE_VIDEOS, SITE, signedInTest as test, signIn } from "./helpers";
import { nextAccount } from "./googleStub";
import { importedList } from "./steps";

test("a list imported on one device shows on another signed in as the same account, and not to a different account", async ({
  page,
  account,
  freshContext,
}) => {
  // Two more browsers: the same account on a second device, already open (and empty) before the import, and
  // another account.
  const second = await (await freshContext()).newPage();
  await signIn(second, account);
  await expect(second.getByText("Your list is empty.")).toBeVisible();
  const stranger = await (await freshContext()).newPage();
  await signIn(stranger, await nextAccount());
  await expect(stranger.getByText("Your list is empty.")).toBeVisible();

  const app = await importedList(page);
  await expectList(app, FIXTURE_VIDEOS);

  // The second device has the list when it opens the app again (no page of the app can be told otherwise)...
  await second.reload();
  await expectList(second, FIXTURE_VIDEOS);
  // ...and so does a device that opens it for the first time.
  const third = await (await freshContext()).newPage();
  await signIn(third, account);
  await expectList(third, FIXTURE_VIDEOS);

  // The other account's browser is not shown it, however it asks.
  await stranger.reload();
  await expect(stranger.getByText("Your list is empty.")).toBeVisible();
  await expect(cards(stranger)).toHaveCount(0);
  await stranger.goto(`${SITE}/#import`);
  await expect(stranger.getByText("No list has been imported yet.")).toBeVisible();
});
