import { expect } from "@playwright/test";
import { GOOGLE_SCRIPT_URL, SIGN_IN_BUTTON } from "./googleStub";
import { guardContext, openWatchLater, SITE, test } from "./helpers";

// The guard every other spec runs under: it must refuse and record a request to a host that is not this machine.
test("a request to any other host is refused and recorded, and the routed hosts are not", async ({ browser }) => {
  const guard = await guardContext(await browser.newContext());
  const page = await guard.context.newPage();
  // The site asks for Google's sign-in script; the guard answers it with the local stand-in, so it is no offender.
  const googleAsked = page.waitForRequest(GOOGLE_SCRIPT_URL);
  await page.goto(`${SITE}/`);
  await googleAsked;
  await expect(page.getByRole("button", { name: SIGN_IN_BUTTON })).toBeVisible();
  expect(guard.offenders).toEqual([]);

  const outcome = await page.evaluate(() => fetch("https://example.test/elsewhere").then(() => "reached", () => "refused"));
  expect(outcome).toBe("refused");
  expect(guard.offenders).toEqual(["https://example.test/elsewhere"]);

  guard.offenders.length = 0;
  await openWatchLater(page);
  await page.evaluate(() => fetch("https://i.ytimg.com/vi/fxtAAAAAA01/mqdefault.jpg", { mode: "no-cors" }));
  expect(guard.offenders).toEqual([]);
  await guard.context.close();
});
