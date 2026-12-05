import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect } from "@playwright/test";
import { expectSample, SHIPPED, test, WORKER } from "./helpers";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

test("no file of the built site or the bookmarklet holds the Gemini key or an address of Gemini", async () => {
  // The key the e2e Worker is given (an invented value): what a key in a built file would look like.
  const vars = await readFile(join(ROOT, "worker", "wrangler.e2e.vars"), "utf8");
  const key = /^GEMINI_API_KEY=(.*)$/m.exec(vars)?.[1]?.trim() ?? "";
  expect(key, "worker/wrangler.e2e.vars names a Gemini key").not.toBe("");

  // Both builds of the site (the deployed one and the one for the local Worker) and the bookmarklet's links.
  const folders = ["web/dist", "web/dist-e2e", "bookmarklet/dist"];
  const holding: string[] = [];
  let looked = 0;
  for (const folder of folders) {
    for (const file of await readdir(join(ROOT, folder), { recursive: true, withFileTypes: true })) {
      if (!file.isFile()) continue;
      const path = join(file.parentPath, file.name);
      const text = (await readFile(path)).toString("latin1");
      looked++;
      // Only the file's name is reported: never the key.
      if (text.includes(key) || /generativelanguage/i.test(text)) holding.push(`${folder}/${file.name}`);
    }
  }
  expect(looked, "the built files were found").toBeGreaterThan(folders.length);
  expect(holding).toEqual([]);
});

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
