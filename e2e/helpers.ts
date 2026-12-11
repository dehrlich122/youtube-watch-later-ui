// Steps the specs share: the fixture served under YouTube's address, a browser context that cannot reach the
// internet (and says so if anything tried), signing in through the page against the local Worker, running the built
// bookmarklet, and reading the app's pages.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { type BrowserContext, test as base, expect, type Locator, type Page } from "@playwright/test";
import { type Account, GOOGLE_SCRIPT_URL, googleStubScript, nextAccount, SIGN_IN_BUTTON } from "./googleStub";
import { FIXTURE_PORT, SHIPPED_PORT, SITE_PORT, WORKER_PORT } from "./playwright.config";

/** The site built for the local Worker (sign-in on); the shipped build, with none, is `SHIPPED`. */
export const SITE = `http://127.0.0.1:${SITE_PORT}`;
export const SHIPPED = `http://127.0.0.1:${SHIPPED_PORT}`;
export const WORKER = `http://127.0.0.1:${WORKER_PORT}`;
export const FIXTURE = `http://127.0.0.1:${FIXTURE_PORT}/watch-later.html`;
const WATCH_LATER = "https://www.youtube.com/playlist?list=WL";

/** What youtube.com sends with its pages: no string may reach a markup or script sink, so the bookmarklet is held to it. */
const YOUTUBE_POLICY = "require-trusted-types-for 'script'";

/** One row of bookmarklet/fixtures/watch-later.html, as the app should show it. `channel` is absent on the row with none. */
export interface FixtureVideo {
  id: string;
  title: string;
  channel?: string;
  /** The length as a card shows it. */
  length: string;
}

// Invented data, copied from the fixture (bookmarklet/fixtures/README.md lists the rows).
export const FIXTURE_VIDEOS: FixtureVideo[] = [
  { id: "fxtAAAAAA01", title: "Invented basics, part one", channel: "Alpha Demo Channel", length: "4:05" },
  { id: "fxtAAAAAA02", title: "A longer lesson with a made-up topic", channel: "Beta Sample Studio", length: "12:34" },
  { id: "fxtAAAAAA03", title: "Feature-length invented documentary", channel: "Alpha Demo Channel", length: "1:02:03" },
  { id: "fxtAAAAAA04", title: "Linked by channel id, not by handle", channel: "Gamma Placeholder", length: "10:01" },
  { id: "fxtAAAAAA05", title: "An item with no channel at all", length: "3:08" },
  { id: "fxtAAAAAA06", title: "Tom & Jerry's \"quiet\" Q&A <live> session", channel: "Beta Sample Studio", length: "30:05" },
  { id: "fxtAAAAAA07", title: "日本語のタイトル и русский заголовок — café ünïcode", channel: "Канал Дельта 日本", length: "0:59" },
  { id: "fxtAAAAAA08", title: "Right at the ten-minute mark", channel: "Gamma Placeholder", length: "10:00" },
  { id: "fxtAAAAAA09", title: "Over ten hours, hour field has two digits", channel: "Epsilon Archive", length: "10:05:00" },
  { id: "fxtAAAAAA10", title: "Exactly one hour", channel: "Alpha Demo Channel", length: "1:00:00" },
  { id: "fxtAAAAAA11", title: "Id with an underscore and a dash", channel: "Epsilon Archive", length: "0:03" },
  { id: "fxt_AAAA-12", title: "Last row of the invented list", channel: "Beta Sample Studio", length: "15:20" },
];

function watchUrl(id: string): string {
  return `https://www.youtube.com/watch?v=${id}`;
}

// 1x1 transparent GIF: the thumbnail every card asks i.ytimg.com for.
const PIXEL = Buffer.from("R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==", "base64");

/** The hosts a page may ask for: this machine, and the three real ones that are answered here instead. */
const ALLOWED_HOSTS = new Set(["127.0.0.1", "www.youtube.com", "i.ytimg.com", "accounts.google.com"]);

/** What `guardContext` set up; `offenders` lists the address of every request that was for any other host. */
interface Guard {
  context: BrowserContext;
  offenders: string[];
}

/**
 * Makes a context safe to run the flow in: the YouTube address is answered by the fixture server, thumbnails by a
 * local image, Google's sign-in script by a stub nobody is signed in on (`signIn` replaces it), clipboard access is
 * granted, and a request to any other host is refused and recorded.
 */
export async function guardContext(context: BrowserContext): Promise<Guard> {
  const offenders: string[] = [];
  context.on("request", (request) => {
    const url = new URL(request.url());
    if ((url.protocol === "http:" || url.protocol === "https:") && !ALLOWED_HOSTS.has(url.hostname)) offenders.push(request.url());
  });
  await context.route(
    (url) => !ALLOWED_HOSTS.has(url.hostname),
    (route) => route.abort(),
  );
  await context.route("https://i.ytimg.com/**", (route) => route.fulfill({ contentType: "image/gif", body: PIXEL }));
  await routeGoogleScript(context, null);
  await context.route("https://www.youtube.com/**", async (route) => {
    const { search } = new URL(route.request().url());
    const response = await route.fetch({ url: `${FIXTURE}${search}` });
    await route.fulfill({ response, headers: { ...response.headers(), "content-security-policy": YOUTUBE_POLICY } });
  });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  return { context, offenders };
}

/** Answers Google's sign-in script from the stub that signs in as `credential` (nobody, when null). The last route set wins. */
async function routeGoogleScript(context: BrowserContext, credential: string | null): Promise<void> {
  await context.route(GOOGLE_SCRIPT_URL, (route) =>
    route.fulfill({ contentType: "text/javascript", body: googleStubScript(credential) }),
  );
}

async function closeGuarded({ context, offenders }: Guard): Promise<void> {
  await context.close();
  expect(offenders, "requests that left the machine").toEqual([]);
}

/**
 * Signs `page` in as `account` the way a person does, through the page: the app loads "Google's" script (the stub),
 * the stub's button hands the app the credential, and the app asks the real local Worker for a session. Loads the
 * site afresh first. Everything else in the same browser context (other tabs, the app tab the
 * bookmarklet opens) is signed in too, because the session is kept in the site's local storage. Also the way back in
 * after "Sign out".
 */
export async function signIn(page: Page, account: Account): Promise<void> {
  await routeGoogleScript(page.context(), account.credential);
  // Always a fresh load: a page that already loaded the script has the stub it was given then.
  await page.goto(`${SITE}/`);
  await page.getByRole("button", { name: SIGN_IN_BUTTON }).click();
  await expect(page.getByText(account.email, { exact: true })).toBeVisible();
}

/**
 * `context` (and so `page`) is guarded in every test; `freshContext` makes another guarded one, with empty storage.
 * `account` is a test account no other test uses (the next of the Worker's allowed pool).
 */
export const test = base.extend<{ freshContext: () => Promise<BrowserContext>; account: Account }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads the fixtures a function needs from this pattern; this one needs none.
  account: async ({}, use) => {
    await use(await nextAccount());
  },
  context: async ({ context }, use) => {
    const guard = await guardContext(context);
    await use(context);
    expect(guard.offenders, "requests that left the machine").toEqual([]);
  },
  freshContext: async ({ browser }, use) => {
    const made: Guard[] = [];
    await use(async () => {
      const guard = await guardContext(await browser.newContext());
      made.push(guard);
      return guard.context;
    });
    for (const guard of made) await closeGuarded(guard);
  },
});

/**
 * `test`, with `page` already signed in as `account`, on the site. Another tab of the same context is signed in too;
 * another browser signed in as the same account calls `signIn(otherPage, account)`.
 */
export const signedInTest = test.extend({
  page: async ({ page, account }, use) => {
    await signIn(page, account);
    await use(page);
  },
});

/** Opens Watch Later under YouTube's address; `pageSize` makes the fixture load that many rows at a time. */
export async function openWatchLater(page: Page, pageSize?: number): Promise<void> {
  await page.goto(pageSize === undefined ? WATCH_LATER : `${WATCH_LATER}&pageSize=${pageSize}`);
}

/** Takes one video out of the fixture page, as if it had left Watch Later. */
async function removeRow(page: Page, id: string): Promise<void> {
  await page.evaluate((videoId) => {
    document.querySelector(`a#video-title[href*="v=${videoId}&"]`)?.closest("ytd-playlist-video-renderer")?.remove();
  }, id);
}

/**
 * Gives one row another video id, in its links and its data (what the bookmarklet reads), as if the list held that
 * video instead. The stand-in answers differently for some ids (`standin.mjs`), and a rename keeps that to this test.
 */
async function renameRow(page: Page, id: string, to: string): Promise<void> {
  await page.evaluate(
    ([from, next]) => {
      for (const link of document.querySelectorAll(`a[href*="v=${from}&"]`)) {
        link.setAttribute("href", (link.getAttribute("href") ?? "").replace(`v=${from}&`, `v=${next}&`));
        // The bookmarklet reads the id from the row's own data first, and the links only when that has none.
        const data = (link.closest("ytd-playlist-video-renderer") as (Element & { data?: { videoId?: string } }) | null)?.data;
        if (data !== undefined) data.videoId = next;
      }
    },
    [id, to],
  );
}

/** The bookmarklet as the script a bookmark would run: the e2e build's link, without `javascript:` and decoded. */
async function bookmarkletScript(): Promise<string> {
  const link = await readFile(fileURLToPath(new URL("../bookmarklet/dist/bookmarklet.e2e.txt", import.meta.url)), "utf8");
  return decodeURIComponent(link.trim().slice("javascript:".length));
}

/**
 * Adds a button to the fixture page whose click runs the bookmarklet, then clicks it: a real click, so the browser
 * counts it as the user action that lets the new tab open. With `blockTab`, `window.open` returns null first.
 *
 * The page holds youtube.com's Trusted Types policy, which refuses a script made from a string, so the script is
 * defined as a function through the debugging protocol (which the policy does not apply to) and the button calls it.
 */
async function clickBookmarklet(page: Page, blockTab: boolean): Promise<void> {
  const script = await bookmarkletScript();
  await page.evaluate(`void (window.runBookmarklet = () => {${script}})`);
  await page.evaluate((block) => {
    if (block) window.open = () => null;
    document.getElementById("run-bookmarklet")?.remove();
    const button = document.createElement("button");
    button.id = "run-bookmarklet";
    button.textContent = "Run bookmarklet";
    Object.assign(button.style, { position: "fixed", top: "8px", right: "8px", zIndex: "2147483646" });
    button.addEventListener("click", () => (window as unknown as { runBookmarklet(): void }).runBookmarklet());
    document.body.append(button);
  }, blockTab);
  await page.getByRole("button", { name: "Run bookmarklet" }).click();
}

/** Runs the bookmarklet on the open Watch Later page; returns the app tab it opens. */
export async function runBookmarklet(page: Page): Promise<Page> {
  const opened = page.waitForEvent("popup");
  await clickBookmarklet(page, false);
  return opened;
}

/** Runs it with new tabs blocked, so it reads the list and offers to copy it. */
export async function runBookmarkletWithoutTab(page: Page): Promise<void> {
  await clickBookmarklet(page, true);
}

/** The bookmarklet's status box on the YouTube page. */
export function statusBox(page: Page): Locator {
  return page.getByRole("status");
}

const IMPORTED = "Your list is imported";

/** Waits for the app tab to say the list is imported. */
export async function waitForImported(app: Page): Promise<void> {
  await expect(app.getByRole("heading", { name: IMPORTED })).toBeVisible({ timeout: 30_000 });
}

/**
 * Opens Watch Later (without the video `without`, and with the video `rename[0]` under the id `rename[1]`, when
 * given), runs the bookmarklet and waits until the app tab has the list; returns that tab.
 */
export async function importFromWatchLater(
  page: Page,
  options: { pageSize?: number; without?: string; rename?: [from: string, to: string] } = {},
): Promise<Page> {
  await openWatchLater(page, options.pageSize);
  if (options.without !== undefined) await removeRow(page, options.without);
  if (options.rename !== undefined) await renameRow(page, ...options.rename);
  const app = await runBookmarklet(page);
  await waitForImported(app);
  return app;
}

/** The summary of a first import of the fixture: 12 found, and the 3 the header counts but the page hides. */
export async function expectFirstSummary(app: Page): Promise<void> {
  await expect(app.getByText("Read 12 videos on Watch Later. Your list is ready.")).toBeVisible();
  await expect(app.getByText("3 videos are private or deleted, so they are not shown.")).toBeVisible();
}

/** "See your list" on the Import page: the list page, in the same tab. */
export async function seeList(app: Page): Promise<void> {
  await app.getByRole("link", { name: /^See your list/ }).click();
}

/** The cards on the list page. */
export function cards(app: Page): Locator {
  return app.getByRole("article");
}

/** The card for one video, found by its link to YouTube. */
export function cardFor(app: Page, id: string): Locator {
  return cards(app).filter({ has: app.locator(`a[href="${watchUrl(id)}"]`) });
}

/** One card matches its fixture row: title, channel (or none), length and the link to the video. */
async function expectCard(app: Page, video: FixtureVideo): Promise<void> {
  const card = cardFor(app, video.id);
  await expect(card).toHaveCount(1);
  await expect(card.getByRole("heading", { name: video.title, exact: true })).toBeVisible();
  // The card holds the length, the title and the channel, in that order, then the two buttons of a signed-in list
  // ("Watched", "Hide"), and nothing else (no genre on an imported list).
  await expect(card).toHaveText(`${video.length}${video.title}${video.channel ?? ""}WatchedHide`);
  await expect(card.getByRole("link")).toHaveAttribute("href", watchUrl(video.id));
}

/** The list page shows exactly these videos, with no "Sample data" banner. */
export async function expectList(app: Page, videos: FixtureVideo[]): Promise<void> {
  await expect(app.getByText("Sample data", { exact: true })).toHaveCount(0);
  await expect(cards(app)).toHaveCount(videos.length);
  for (const video of videos) await expectCard(app, video);
}

/** The sample list the app opens on when nothing is stored. */
export async function expectSample(app: Page): Promise<void> {
  await expect(app.getByText("Sample data", { exact: true })).toBeVisible();
}

const run = promisify(execFile);
const WORKER_DIRECTORY = fileURLToPath(new URL("../worker/", import.meta.url));
// The package's exports map does not list its bin, so find the package and go to the file (as worker-server.mjs does).
const WRANGLER = join(dirname(createRequire(import.meta.url).resolve("wrangler/package.json")), "bin", "wrangler.js");

/**
 * `wrangler kv key <args>` on the e2e Worker's simulated KV (the same config and state folder worker-server.mjs starts it
 * with). Each call starts its own copy of the simulator on the same files, and two at once can make one answer "500", so
 * a failed call is tried again (up to three times) before its error, with the stored value left out, is thrown.
 */
async function kvKey(...args: string[]): Promise<string> {
  const command = [WRANGLER, "kv", "key", ...args, "--local", "--binding", "STORE", "-c", "wrangler.e2e.jsonc", "--persist-to", ".wrangler/e2e-state"];
  for (let attempt = 1; ; attempt++) {
    try {
      const { stdout } = await run(process.execPath, command, {
        cwd: WORKER_DIRECTORY,
        env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
        maxBuffer: 64 * 1024 * 1024,
      });
      return stdout;
    } catch (error) {
      if (attempt === 3) throw new Error(`wrangler kv key ${args[0]} failed ${attempt} times: ${String((error as { stderr?: string }).stderr ?? error).slice(0, 300)}`);
      await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
    }
  }
}

/**
 * Rewrites the account's stored list (`<account>:list`, the `GET /library` body, layout in worker/src/store.ts) while the
 * Worker runs: `change` gets the list's videos and may edit them in place. Everything else is kept as stored, and the
 * KV metadata is written as the Worker wrote it (a list with no marks has `marksRev` 0, which is what the Worker compares
 * with the marks' `rev`). This is how a test puts an account into a state only an older version of the app could have
 * left behind.
 */
export async function rewriteStoredList(account: Account, change: (videos: Record<string, unknown>[]) => void): Promise<void> {
  const email = account.email.trim().toLowerCase();
  const key = `a:${createHash("sha256").update(email).digest("hex")}:list`;
  const stored = JSON.parse(await kvKey("get", key, "--text")) as { library: { videos: Record<string, unknown>[] } };
  change(stored.library.videos);
  await kvKey("put", key, JSON.stringify(stored), "--metadata", JSON.stringify({ marksRev: 0, shape: 2 }));
}
