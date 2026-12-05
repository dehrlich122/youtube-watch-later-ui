// Labelling (M4): after an import the app has the Worker label each video in passes (`POST /classify`), shows
// "Labelling: n of total", and the labels reach the page. The stand-in answers for Gemini (`standin.mjs`): labels worked
// out from each video's id (the same id always gets the same labels, and the summary names the id), and, for the ids it
// names by prefix, a busy answer (`fxtBUSY`), the daily limit (`fxtDAILY`) or a video left out of the answer (`fxtSKIP`).
//
// What a card shows of its labels: an imported card has its thumbnail in the coloured block, so neither the genre's name
// nor the summary is written on it (cards look as the sample's do, docs/M4/M4.md). So "a card's genre" is read as the
// group it sits in (the list opens grouped by genre) and the block's genre colour; the summary is read from the page's
// own copy of the list (`wlo.copy`), which holds what the Worker sent.
import { expect, type Page } from "@playwright/test";
import { CLASSIFY_RETRIES } from "../shared/src/api";
import { cardFor, cards, expectList, FIXTURE_VIDEOS, importFromWatchLater, signedInTest as test, signIn } from "./helpers";
import {
  type CopiedVideo,
  cardIds,
  copiedVideos,
  groupsOnPage,
  importedList,
  labellingLine,
  labellingWordsSeen,
  recordLabellingLine,
  waitForDetails,
  waitForLabelled,
  watchClassify,
} from "./steps";

const IDS = FIXTURE_VIDEOS.map((video) => video.id);
const NO_GENRE = "No genre yet";

/** The ids of the copy's videos whose `field` is `value`, sorted. */
function idsWith(videos: CopiedVideo[], field: "genre" | "format", value: string): string[] {
  return videos.filter((video) => video[field] === value).map((video) => video.id).sort();
}

/** The distinct values of a labelled field in the copy, in the order first met. */
function valuesOf(videos: CopiedVideo[], field: "genre" | "format"): string[] {
  return [...new Set(videos.map((video) => video[field]).filter((value): value is string => value !== undefined))];
}

/** Waits for the page to be quiet (nothing asked for in half a second), so "no request was made" is not just "not yet". */
async function settle(app: Page): Promise<void> {
  await app.waitForLoadState("networkidle");
}

/** The genre chip for one genre: its name, then its count. */
function genreChip(app: Page, genre: string) {
  const escaped = genre.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return app.getByRole("group", { name: "Genre" }).getByRole("button", { name: new RegExp(`^${escaped}\\s*\\d+$`) });
}

/** A drop-down of the filter panel, found by its visible label (the labels' own text holds every option, so `getByLabel` cannot tell "Format" from "Group by"). */
function selectField(app: Page, label: string) {
  return app.locator("label.field").filter({ has: app.locator(".field__label", { hasText: new RegExp(`^${label}$`) }) }).locator("select");
}

test("after an import the labelling line counts and goes away, and each card sits under its genre with its label", async ({ page, context }) => {
  await recordLabellingLine(context);
  const app = await importedList(page);
  await waitForLabelled(app);

  // The line said "Labelling: n of 12" while it ran (recorded, because one pass is quick), and now says nothing.
  const said = await labellingWordsSeen(app);
  expect(said.length).toBeGreaterThan(0);
  for (const words of said) expect(words).toMatch(/^Labelling: [\d,]+ of 12$/);
  await expect(labellingLine(app)).toHaveText("");

  // What the page holds for each video is the stand-in's label: a genre, and a summary that names the video's own id.
  const videos = await copiedVideos(app);
  expect(videos.map((video) => video.id).sort()).toEqual([...IDS].sort());
  for (const video of videos) {
    expect(video.classification, video.id).toBe("done");
    expect(video.genre, video.id).toBeTruthy();
    expect(video.summary, video.id).toContain(video.id);
  }

  // Every card sits under the heading of its own genre, none under "No genre yet", and the block carries a genre colour.
  const groups = await groupsOnPage(app);
  expect(groups.map((group) => group.label)).not.toContain(NO_GENRE);
  const groupOf = new Map(groups.flatMap((group) => group.ids.map((id) => [id, group.label] as const)));
  expect(groupOf.size).toBe(IDS.length);
  for (const video of videos) {
    expect(groupOf.get(video.id), video.id).toBe(video.genre);
    await expect(cardFor(app, video.id).locator(".card__block")).toHaveAttribute("style", /var\(--genre-/);
  }
});

test("a genre chip leaves exactly the cards with that genre, and the groups by genre add up to the list", async ({ page }) => {
  const app = await importedList(page);
  await waitForLabelled(app);
  await expect(cards(app)).toHaveCount(IDS.length);
  // The expected sets come from the page's copy of the labels (each id's labels are fixed by the stand-in, so they are
  // the same on every run), and the cards are checked against them.
  const videos = await copiedVideos(app);
  const genres = valuesOf(videos, "genre");
  expect(genres.length, "the stand-in gives the fixture more than one genre").toBeGreaterThan(1);

  const groups = await groupsOnPage(app);
  expect(groups.map((group) => group.count).reduce((sum, count) => sum + count, 0)).toBe(IDS.length);
  for (const genre of genres) {
    const group = groups.find((candidate) => candidate.label === genre);
    expect(group?.count, genre).toBe(idsWith(videos, "genre", genre).length);
    expect([...(group?.ids ?? [])].sort(), genre).toEqual(idsWith(videos, "genre", genre));
  }

  const [chosen] = genres;
  await expect(genreChip(app, chosen).locator(".chip__count")).toHaveText(String(idsWith(videos, "genre", chosen).length));
  await genreChip(app, chosen).click();
  await expect.poll(async () => (await cardIds(app)).sort()).toEqual(idsWith(videos, "genre", chosen));
  expect((await groupsOnPage(app)).map((group) => group.label)).toEqual([chosen]);

  await app.getByRole("group", { name: "Genre" }).getByRole("button", { name: "All", exact: true }).click();
  await expect(cards(app)).toHaveCount(IDS.length);
});

test("the format filter leaves exactly the cards with that format, and the groups by format add up to the list", async ({ page }) => {
  const app = await importedList(page);
  await waitForLabelled(app);
  await expect(cards(app)).toHaveCount(IDS.length);
  const videos = await copiedVideos(app);
  const formats = valuesOf(videos, "format");
  expect(formats.length, "the stand-in gives the fixture more than one format").toBeGreaterThan(1);

  await selectField(app, "Group by").selectOption({ label: "Format" });
  const groups = await groupsOnPage(app);
  expect(groups.map((group) => group.count).reduce((sum, count) => sum + count, 0)).toBe(IDS.length);
  for (const format of formats) {
    const group = groups.find((candidate) => candidate.label === format);
    expect([...(group?.ids ?? [])].sort(), format).toEqual(idsWith(videos, "format", format));
    expect(group?.count, format).toBe(idsWith(videos, "format", format).length);
  }

  const [chosen] = formats;
  await selectField(app, "Format").selectOption({ value: chosen });
  await expect.poll(async () => (await cardIds(app)).sort()).toEqual(idsWith(videos, "format", chosen));
  expect((await groupsOnPage(app)).map((group) => group.label)).toEqual([chosen]);
});

test("a second device signed in as the same account has the labels and does not ask for any", async ({ page, account, freshContext }) => {
  const app = await importedList(page);
  await waitForLabelled(app);
  const first = new Map((await copiedVideos(app)).map((video) => [video.id, video]));

  const context = await freshContext();
  const classify = watchClassify(context);
  const second = await context.newPage();
  await signIn(second, account);
  await expectList(second, FIXTURE_VIDEOS);
  await expect(second.getByRole("group", { name: "Genre" })).toBeVisible();
  await expect(labellingLine(second)).toHaveText("");

  // The same labels, from the Worker, and each card under its genre.
  const videos = await copiedVideos(second);
  expect(videos).toHaveLength(IDS.length);
  for (const video of videos) {
    expect(video.classification, video.id).toBe("done");
    expect(video.genre, video.id).toBe(first.get(video.id)?.genre);
    expect(video.summary, video.id).toBe(first.get(video.id)?.summary);
  }
  const groups = await groupsOnPage(second);
  expect(groups.map((group) => group.label)).not.toContain(NO_GENRE);
  for (const group of groups) expect([...group.ids].sort(), group.label).toEqual(idsWith(videos, "genre", group.label));

  await settle(second);
  expect(classify.count(), "POST /classify requests from the second device").toBe(0);
});

test("importing again with nothing new asks for no labels", async ({ page, context }) => {
  const classify = watchClassify(context);
  const app = await importedList(page);
  await waitForLabelled(app);
  const labelled = await copiedVideos(app);
  const before = classify.count();
  expect(before, "the first import labelled the list in passes").toBeGreaterThan(0);

  const again = await importFromWatchLater(page);
  await waitForDetails(again);
  await settle(again);
  expect(classify.count() - before, "POST /classify requests after the second import").toBe(0);
  expect(await copiedVideos(again)).toEqual(labelled);
});

test("importing again with one new video asks once, and only that video gets a label", async ({ page, context }) => {
  const classify = watchClassify(context);
  const NEW = FIXTURE_VIDEOS[11].id;
  const app = await importedList(page, { without: NEW });
  await waitForLabelled(app);
  const labelled = await copiedVideos(app);
  expect(labelled).toHaveLength(IDS.length - 1);
  const before = classify.count();

  const again = await importFromWatchLater(page);
  await waitForDetails(again);
  await waitForLabelled(again);
  await settle(again);
  expect(classify.count() - before, "POST /classify requests after the second import").toBe(1);

  const videos = await copiedVideos(again);
  expect(videos).toHaveLength(IDS.length);
  const added = videos.find((video) => video.id === NEW);
  expect(added?.classification).toBe("done");
  expect(added?.summary).toContain(NEW);
  // The others keep the labels they had.
  expect(videos.filter((video) => video.id !== NEW)).toEqual(labelled);
});

test("a video the model left out is listed under No genre yet, the rest are labelled, and a reload does not send it again", async ({ page, context }) => {
  const [skipped, rest] = [FIXTURE_VIDEOS[4], FIXTURE_VIDEOS.filter((_, index) => index !== 4)];
  const SKIP = "fxtSKIP0001";
  const classify = watchClassify(context);
  const app = await importedList(page, { rename: [skipped.id, SKIP] });
  await waitForLabelled(app);
  await expect(cards(app)).toHaveCount(IDS.length);

  const videos = await copiedVideos(app);
  expect(videos.find((video) => video.id === SKIP)?.classification).toBe("failed");
  for (const video of videos.filter((candidate) => candidate.id !== SKIP)) expect(video.classification, video.id).toBe("done");

  const groups = await groupsOnPage(app);
  expect(groups.find((group) => group.label === NO_GENRE)).toMatchObject({ count: 1, ids: [SKIP] });
  expect(groups.at(-1)?.label, "the group of unlabelled videos comes last").toBe(NO_GENRE);
  expect(groups.map((group) => group.count).reduce((sum, count) => sum + count, 0)).toBe(IDS.length);
  for (const video of rest) {
    const group = groups.find((candidate) => candidate.ids.includes(video.id));
    expect(group?.label, video.id).toBe(videos.find((candidate) => candidate.id === video.id)?.genre);
  }

  // A video that came back "failed" is not sent again: opening the app makes no pass.
  const before = classify.count();
  await app.reload();
  await expect(cards(app)).toHaveCount(IDS.length);
  await settle(app);
  expect(classify.count() - before, "POST /classify requests after the reload").toBe(0);
  await expect(labellingLine(app)).toHaveText("");
});

test("when the day's limit is used up the app says so without an error or a button, the list still works, and a reload tries once more", async ({
  page,
  context,
}) => {
  const DAILY = "Today's labelling limit is used up. Labelling carries on tomorrow.";
  const classify = watchClassify(context);
  const app = await importedList(page, { rename: [FIXTURE_VIDEOS[4].id, "fxtDAILY001"] });
  const line = labellingLine(app);
  await expect(line).toHaveText(DAILY);
  await expect(line.getByRole("button")).toHaveCount(0);
  // Not an error: no alert, and nothing in the line carries a class that says error, alert or notice.
  await expect(line.locator('[role="alert"], [class*="error"], [class*="alert"], [class*="notice"]')).toHaveCount(0);
  expect(await line.getAttribute("role")).toBeNull();
  expect(classify.count(), "one pass, then the app stops").toBe(1);

  // Nothing was labelled, so no card has a genre and the genre controls are not offered yet.
  for (const video of await copiedVideos(app)) {
    expect(video.genre, video.id).toBeUndefined();
    expect(video.classification, video.id).toBeUndefined();
  }
  await expect(app.getByText("Genres and formats appear here once your videos are labelled.")).toBeVisible();
  await expect(app.getByRole("group", { name: "Genre" })).toHaveCount(0);

  // The rest of the list is usable: the length chips narrow the cards (under five minutes: 4:05, 3:08, 0:59 and 0:03).
  await expect(cards(app)).toHaveCount(IDS.length);
  await app.getByRole("button", { name: /^<5/ }).click();
  await expect(cards(app)).toHaveCount(4);
  await app.getByRole("button", { name: "Any", exact: true }).click();
  await expect(cards(app)).toHaveCount(IDS.length);

  // Opening the app again tries once more, and hears the same.
  await app.reload();
  await expect(labellingLine(app)).toHaveText(DAILY);
  expect(classify.count(), "POST /classify requests in all: the import's and the reload's").toBe(2);
});

// The busy answer is followed after the delay it gives, but the app starts passes at least CLASSIFY_PASS_GAP_SECONDS
// (5) apart, so the retries take about 10 seconds of real time: this one test is allowed a minute.
test("when the labelling service stays busy the app pauses after its retries and offers Try again", async ({ page, context }) => {
  test.setTimeout(60_000);
  const classify = watchClassify(context);
  const app = await importedList(page, { rename: [FIXTURE_VIDEOS[4].id, "fxtBUSY0001"] });
  const line = labellingLine(app);
  await expect(line).toHaveText(
    "Labelling is paused because the labelling service is busy. It carries on the next time you open the app. Try again",
    { timeout: 40_000 },
  );
  await expect(line.getByRole("button", { name: "Try again" })).toBeVisible();

  // The contract (shared/src/api.ts): the app follows at most CLASSIFY_RETRIES `retry` answers in a row, the first
  // one included (labelling.ts counts it, so three busy answers end the run), then stops. A fourth request would break that.
  expect(classify.count(), "POST /classify requests").toBe(CLASSIFY_RETRIES);
  // Nothing was labelled, and nothing is marked failed: the videos wait for the next opening.
  for (const video of await copiedVideos(app)) expect(video.classification, video.id).toBeUndefined();
});
