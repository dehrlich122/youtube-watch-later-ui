import { expect } from "@playwright/test";
import { guardContext, openWatchLater, SITE, test } from "./helpers";

// The guard every other spec runs under: it must refuse and record a request to a host that is not this machine.
test("a request to any other host is refused and recorded, and the routed hosts are not", async ({ browser }) => {
  const guard = await guardContext(await browser.newContext());
  const page = await guard.context.newPage();
  await page.goto(`${SITE}/`);

  const outcome = await page.evaluate(() => fetch("https://example.test/elsewhere").then(() => "reached", () => "refused"));
  expect(outcome).toBe("refused");
  expect(guard.offenders).toEqual(["https://example.test/elsewhere"]);

  guard.offenders.length = 0;
  await openWatchLater(page);
  await page.evaluate(() => fetch("https://i.ytimg.com/vi/fxtAAAAAA01/mqdefault.jpg", { mode: "no-cors" }));
  expect(guard.offenders).toEqual([]);
  await guard.context.close();
});
