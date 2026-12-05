import { expect } from "@playwright/test";
import { expectSample, SHIPPED, test, WORKER } from "./helpers";

// `npm run build` makes the site that is deployed: no Worker address, so no sign-in. The other specs run the build
// made for the local Worker; this is the one check on the shipped one.
test("the shipped build shows the sample, offers no sign-in, and asks neither the Worker nor Google for anything", async ({
  page,
}) => {
  const requested: string[] = [];
  page.on("request", (request) => requested.push(request.url()));

  await page.goto(`${SHIPPED}/`);
  await expect(page.getByRole("heading", { name: "Watch Later Organizer", level: 1 })).toBeVisible();
  await expectSample(page);
  await expect(page.getByRole("button", { name: /sign in/i })).toHaveCount(0);
  await expect(page.getByText("Sign out", { exact: true })).toHaveCount(0);

  // Let anything the page would start on its own start, then look at what it asked for.
  await page.waitForLoadState("networkidle");
  expect(requested.filter((url) => url.startsWith(WORKER) || new URL(url).hostname === "accounts.google.com")).toEqual([]);
});
