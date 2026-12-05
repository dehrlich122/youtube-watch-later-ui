// `POST /enrich` against the stand-in YouTube client (`scriptedYouTube`) and the stores: the memory store for what a
// pass does, the KV store on `KvFake` for how many KV calls it costs (`store.ts`'s header). Nothing reaches YouTube.
import { type ApiError, type EnrichResponse, LABELS_VERSION, type LibraryResponse, type Video, type YouTubeDetails } from "shared";
import { describe, expect, it } from "vitest";
import { storedVideo, T0 } from "../../shared/src/importTestBuilders";
import type { AccountContext, Deps } from "./deps";
import { handleEnrich } from "./enrich";
import type { Env } from "./env";
import { KvFake } from "./kvFake";
import { scriptedLabeller } from "./labellerFake";
import type { AccountStore } from "./store";
import { openKvStore } from "./storeKv";
import { createMemoryStores, openMemoryStore } from "./storeMemory";
import { ENRICH_PASS_SIZE, type YouTubeClient, type YouTubeFetch } from "./youtube";
import { QUOTA_MESSAGE, sampleDetails, scriptedYouTube, UPSTREAM_MESSAGE, type YouTubeScript } from "./youtubeFake";

const ALICE = "alice@example.com";
const BOB = "bob@example.com";

function contextFor(deps: Deps, email = ALICE): AccountContext {
  return {
    request: new Request("https://worker.example.com/enrich", { method: "POST" }),
    deps,
    body: undefined,
    email,
    params: {},
  };
}

function depsOver(openStore: Deps["openStore"], youtube: YouTubeClient): Deps {
  return {
    env: {} as Env,
    now: () => new Date("2026-12-05T12:00:00.000Z"),
    openStore,
    youtube,
    fetcher: () => Promise.reject(new Error("no network in tests")),
    labeller: scriptedLabeller({}),
  };
}

/** A memory-backed world: `deps` for the handler and `store(email)` to look inside. */
function memoryWorld(script: YouTubeScript = {}) {
  const stores = createMemoryStores();
  const youtube = scriptedYouTube(script);
  return {
    youtube,
    deps: depsOver((email) => openMemoryStore(stores, email), youtube),
    store: (email = ALICE) => openMemoryStore(stores, email),
  };
}

/** A KV-backed world on a fake KV, with its counters. */
function kvWorld(script: YouTubeScript = {}) {
  const kv = new KvFake();
  const youtube = scriptedYouTube(script);
  return {
    kv,
    youtube,
    deps: depsOver((email) => openKvStore(kv, email, 0), youtube),
    store: (email = ALICE) => openKvStore(kv, email, 0),
  };
}

function idsOf(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `v${String(i).padStart(5, "0")}`);
}

async function run(deps: Deps, email = ALICE): Promise<{ status: number; body: EnrichResponse & ApiError }> {
  const response = await handleEnrich(contextFor(deps, email));
  return { status: response.status, body: (await response.json()) as EnrichResponse & ApiError };
}

async function seed(store: AccountStore, videos: Video[]): Promise<void> {
  await store.saveList({ videos, updatedAt: T0, lastImportedAt: T0 });
}

async function awaiting(store: AccountStore): Promise<number> {
  return (JSON.parse(await store.libraryResponseText()) as LibraryResponse).awaitingEnrichment;
}

describe("a pass", () => {
  it("settles waiting videos: found with details, not-found with unavailable", async () => {
    const world = memoryWorld({
      details: {
        aaa: sampleDetails({ uploadedAt: "2020-02-03T04:05:06.000Z", viewCount: 77, lengthSeconds: 600 }),
        ccc: sampleDetails({ uploadedAt: "2019-01-01T00:00:00.000Z", viewCount: undefined }),
      },
    });
    const store = await world.store();
    await seed(store, [storedVideo("aaa"), storedVideo("bbb"), storedVideo("ccc")]);
    const { status, body } = await run(world.deps);
    expect(status).toBe(200);
    expect(body.handled).toBe(3);
    expect(body.remaining).toBe(0);
    // aaa and ccc were found and now wait for labels; bbb is not-found and never will.
    expect(body.awaitingClassification).toBe(2);
    expect(body.videos).toEqual([
      storedVideo("aaa", { enrichment: "found", uploadedAt: "2020-02-03T04:05:06.000Z", viewCount: 77, lengthSeconds: 600 }),
      storedVideo("bbb", { enrichment: "not-found", unavailable: true }),
      storedVideo("ccc", { enrichment: "found", uploadedAt: "2019-01-01T00:00:00.000Z", lengthSeconds: 900 }),
    ]);
    expect(body.videos[2]).not.toHaveProperty("viewCount");
    // What the app would read next is what the pass answered.
    expect((await store.loadList())?.videos).toEqual(body.videos);
    expect(await awaiting(store)).toBe(0);
  });

  it("counts every video waiting for labels in the list, not only the ones this pass found", async () => {
    const world = memoryWorld({ details: { eee: sampleDetails() } });
    const store = await world.store();
    await seed(store, [
      storedVideo("aaa", { enrichment: "found" }),
      storedVideo("bbb", { enrichment: "found", classification: "done", labelsVersion: LABELS_VERSION }),
      storedVideo("ccc", { enrichment: "found", classification: "failed", labelsVersion: LABELS_VERSION }),
      storedVideo("ddd", { enrichment: "not-found", unavailable: true }),
      storedVideo("eee"),
    ]);
    const { body } = await run(world.deps);
    expect(body).toMatchObject({ handled: 1, remaining: 0, awaitingClassification: 2 });
  });

  it("saves the details it found, with descriptions, and none for a not-found video", async () => {
    const world = memoryWorld({ details: { aaa: sampleDetails({ description: "About aaa." }) } });
    const store = await world.store();
    await seed(store, [storedVideo("aaa"), storedVideo("bbb")]);
    await run(world.deps);
    expect([...(await store.loadDetails(["aaa", "bbb"])).keys()]).toEqual(["aaa"]);
    expect(await store.loadDescriptions(["aaa", "bbb"])).toEqual(new Map([["aaa", "About aaa."]]));
  });

  it("keeps a page's length and takes YouTube's only for a video that has none", async () => {
    const world = memoryWorld({
      details: { aaa: sampleDetails({ lengthSeconds: 999 }), bbb: sampleDetails({ lengthSeconds: 999 }), ccc: sampleDetails({ lengthSeconds: undefined }) },
    });
    const store = await world.store();
    await seed(store, [storedVideo("aaa", { lengthSeconds: 123 }), storedVideo("bbb"), storedVideo("ccc")]);
    const { body } = await run(world.deps);
    expect(body.videos.map((v) => v.lengthSeconds)).toEqual([123, 999, undefined]);
    expect(body.videos[2]).not.toHaveProperty("lengthSeconds");
    // The stored details keep YouTube's own length for aaa, whatever the page said.
    expect((await store.loadDetails(["aaa"])).get("aaa")?.lengthSeconds).toBe(999);
  });

  it("changes only the fields it says, and keeps what else the video has", async () => {
    const world = memoryWorld({ details: { aaa: sampleDetails() } });
    const store = await world.store();
    const before = storedVideo("aaa", {
      channelName: "A channel",
      channelId: "UCinvented",
      position: 7,
      genre: "Tech & Apps",
      summary: "Invented summary.",
      lengthSeconds: 321,
    });
    await seed(store, [before]);
    const { body } = await run(world.deps);
    expect(body.videos[0]).toEqual({ ...before, enrichment: "found", uploadedAt: "2021-03-04T05:06:07.000Z", viewCount: 4200 });
  });

  it("leaves videos that already have enrichment as they were, and answers changed ones in list order", async () => {
    const world = memoryWorld({ details: { aaa: sampleDetails(), ccc: sampleDetails(), eee: sampleDetails() } });
    const store = await world.store();
    const done = storedVideo("bbb", { enrichment: "found", viewCount: 5 });
    const gone = storedVideo("ddd", { enrichment: "not-found", unavailable: true });
    await seed(store, [storedVideo("eee"), done, storedVideo("aaa"), gone, storedVideo("ccc")]);
    const { body } = await run(world.deps);
    expect(body.videos.map((v) => v.id)).toEqual(["eee", "aaa", "ccc"]);
    expect(world.youtube.calls).toEqual([["eee", "aaa", "ccc"]]);
    const stored = (await store.loadList())?.videos ?? [];
    expect(stored.map((v) => v.id)).toEqual(["eee", "bbb", "aaa", "ddd", "ccc"]);
    expect(stored[1]).toEqual(done);
    expect(stored[3]).toEqual(gone);
  });

  it("keeps a watched or hidden mark through a pass, in the stored list and the answer", async () => {
    const world = memoryWorld({ details: { aaa: sampleDetails(), bbb: sampleDetails() } });
    const store = await world.store();
    await seed(store, [storedVideo("aaa"), storedVideo("bbb")]);
    await store.saveMark("aaa", { watched: true, hidden: false });
    await store.saveMark("bbb", { watched: false, hidden: true });
    const { body } = await run(world.deps);
    expect(body.videos.map((v) => [v.id, v.watched, v.hidden])).toEqual([
      ["aaa", true, false],
      ["bbb", false, true],
    ]);
    expect((await store.loadList())?.videos.map((v) => [v.watched, v.hidden])).toEqual([
      [true, false],
      [false, true],
    ]);
  });

  it("keeps the list's own dates and does not touch the archive or the log", async () => {
    const world = memoryWorld({ details: { aaa: sampleDetails() } });
    const store = await world.store();
    await store.saveList({ videos: [storedVideo("aaa")], updatedAt: T0, lastImportedAt: "2026-01-02T00:00:00.000Z" });
    await store.saveArchive([storedVideo("old")]);
    await run(world.deps);
    const list = await store.loadList();
    expect(list).toMatchObject({ updatedAt: T0, lastImportedAt: "2026-01-02T00:00:00.000Z" });
    expect(await store.loadArchive()).toEqual([storedVideo("old")]);
  });

  it("keeps two accounts apart", async () => {
    const world = memoryWorld({ details: { aaa: sampleDetails(), zzz: sampleDetails() } });
    await seed(await world.store(ALICE), [storedVideo("aaa")]);
    await seed(await world.store(BOB), [storedVideo("zzz")]);
    const { body } = await run(world.deps, ALICE);
    expect(body.videos.map((v) => v.id)).toEqual(["aaa"]);
    expect(world.youtube.calls).toEqual([["aaa"]]);
    expect(await awaiting(await world.store(BOB))).toBe(1);
    expect((await (await world.store(BOB)).loadDetails(["zzz", "aaa"])).size).toBe(0);
  });

  it("leaves a video waiting when the client reports it neither found nor missing", async () => {
    const half: YouTubeClient = {
      async fetchDetails(): Promise<YouTubeFetch> {
        return { ok: true, details: new Map([["aaa", sampleDetails()]]), missing: [] };
      },
    };
    const stores = createMemoryStores();
    const deps = depsOver((email) => openMemoryStore(stores, email), half);
    const store = await openMemoryStore(stores, ALICE);
    await seed(store, [storedVideo("aaa"), storedVideo("bbb")]);
    const { body } = await run(deps);
    expect(body).toMatchObject({ handled: 1, remaining: 1 });
    expect((await store.loadList())?.videos.map((v) => v.enrichment)).toEqual(["found", undefined]);
  });

  it("makes no progress, and says so, when the client settles nothing", async () => {
    const none: YouTubeClient = { fetchDetails: async () => ({ ok: true, details: new Map(), missing: [] }) };
    const stores = createMemoryStores();
    const store = await openMemoryStore(stores, ALICE);
    await seed(store, [storedVideo("aaa")]);
    const { body } = await run(depsOver((email) => openMemoryStore(stores, email), none));
    expect(body).toEqual({ handled: 0, remaining: 1, videos: [], awaitingClassification: 0 });
    expect((await store.loadList())?.videos[0].enrichment).toBeUndefined();
  });
});

describe("a pass with nothing to do", () => {
  it("answers 0 and 0 for a list with nothing waiting, calling no one and writing nothing", async () => {
    const world = kvWorld();
    const store = await world.store();
    await seed(store, [storedVideo("aaa", { enrichment: "found" }), storedVideo("bbb", { enrichment: "not-found" })]);
    world.kv.resetCounts();
    const { status, body } = await run(world.deps);
    expect(status).toBe(200);
    expect(body).toEqual({ handled: 0, remaining: 0, videos: [], awaitingClassification: 1 });
    expect(world.youtube.calls).toEqual([]);
    expect(world.kv.writes).toBe(0);
    expect(world.kv.putLog).toEqual([]);
  });

  it("answers 0 and 0 for an account that has never imported, writing nothing", async () => {
    const world = kvWorld();
    const { status, body } = await run(world.deps);
    expect(status).toBe(200);
    expect(body).toEqual({ handled: 0, remaining: 0, videos: [], awaitingClassification: 0 });
    expect(world.youtube.calls).toEqual([]);
    expect(world.kv.writes).toBe(0);
  });

  it("answers 0 and 0 for an empty list", async () => {
    const world = memoryWorld();
    await seed(await world.store(), []);
    expect((await run(world.deps)).body).toEqual({
      handled: 0,
      remaining: 0,
      videos: [],
      awaitingClassification: 0,
    });
    expect(world.youtube.calls).toEqual([]);
  });
});

describe("a pass YouTube fails", () => {
  it.each([
    ["quota", QUOTA_MESSAGE],
    ["upstream", UPSTREAM_MESSAGE],
  ] as const)("answers youtube-unavailable on %s and changes nothing", async (fail, message) => {
    const world = kvWorld({ fail, details: { aaa: sampleDetails() } });
    const store = await world.store();
    const videos = [storedVideo("aaa"), storedVideo("bbb", { enrichment: "found" }), storedVideo("ccc")];
    await seed(store, videos);
    await store.saveDetails(new Map([["bbb", sampleDetails()]]));
    const detailsBefore = await store.loadDetails(["aaa", "bbb", "ccc"]);
    world.kv.resetCounts();

    const { status, body } = await run(world.deps);
    expect(status).toBe(503);
    expect(body).toEqual({ code: "youtube-unavailable", message });
    expect(world.kv.writes).toBe(0);
    expect((await store.loadList())?.videos).toEqual(videos);
    expect(await store.loadDetails(["aaa", "bbb", "ccc"])).toEqual(detailsBefore);
    expect(await awaiting(store)).toBe(2);
  });

  it("lets a programming error from the client reach the router, changing nothing", async () => {
    const broken: YouTubeClient = {
      fetchDetails: async () => {
        throw new Error("boom");
      },
    };
    const stores = createMemoryStores();
    const store = await openMemoryStore(stores, ALICE);
    await seed(store, [storedVideo("aaa")]);
    await expect(handleEnrich(contextFor(depsOver((email) => openMemoryStore(stores, email), broken)))).rejects.toThrow("boom");
    expect(await awaiting(store)).toBe(1);
  });
});

describe("the KV calls of a pass", () => {
  it("are 4 reads and 3 writes", async () => {
    const world = kvWorld({ details: { aaa: sampleDetails(), bbb: sampleDetails() } });
    const store = await world.store();
    await seed(store, [storedVideo("aaa"), storedVideo("bbb"), storedVideo("ccc")]);
    world.kv.resetCounts();
    const { body } = await run(world.deps);
    expect(body).toMatchObject({ handled: 3, remaining: 0 });
    expect(world.kv.reads).toBe(4);
    expect(world.kv.writes).toBe(3);
    expect(world.kv.putLog.map(([key]) => key.split(":").slice(2).join(":"))).toEqual(["desc", "details", "list"]);
  });

  it("need no details read or write when YouTube knows none of the videos", async () => {
    const world = kvWorld();
    const store = await world.store();
    await seed(store, [storedVideo("aaa")]);
    world.kv.resetCounts();
    await run(world.deps);
    expect(world.kv.reads).toBe(2);
    expect(world.kv.writes).toBe(1);
  });

  it("stay at 4 and 3 for a full pass of 500", async () => {
    const ids = idsOf(ENRICH_PASS_SIZE + 20);
    const world = kvWorld({ details: new Map(ids.map((id) => [id, sampleDetails()])) });
    const store = await world.store();
    await seed(store, ids.map((id) => storedVideo(id)));
    world.kv.resetCounts();
    await run(world.deps);
    expect(world.kv.reads).toBe(4);
    expect(world.kv.writes).toBe(3);
  });
});

describe("a long list", () => {
  it("is settled in exactly three passes of 500, 500 and 200, asking about no video twice", async () => {
    const ids = idsOf(1200);
    const known = new Map<string, YouTubeDetails>(ids.filter((_, i) => i % 7 !== 0).map((id) => [id, sampleDetails()]));
    const world = kvWorld({ details: known });
    const store = await world.store();
    await seed(store, ids.map((id) => storedVideo(id)));

    const passes: EnrichResponse[] = [];
    for (let pass = 0; pass < 3; pass++) passes.push((await run(world.deps)).body);
    expect(passes.map((p) => [p.handled, p.remaining, p.videos.length])).toEqual([
      [500, 700, 500],
      [500, 200, 500],
      [200, 0, 200],
    ]);
    // The first of each pass's ids follows on from the last pass: list order, no repeats.
    expect(world.youtube.calls.map((call) => call.length)).toEqual([500, 500, 200]);
    expect(world.youtube.calls.flat()).toEqual(ids);
    expect(world.youtube.requests.map((r) => r.length)).toEqual([...Array(10).fill(50), ...Array(10).fill(50), ...Array(4).fill(50)]);
    expect(await awaiting(store)).toBe(0);

    // A fourth pass finds nothing to do.
    // 172 of the 1,200 (every seventh) are not-found; the other 1,028 now wait for labels.
    expect((await run(world.deps)).body).toEqual({ handled: 0, remaining: 0, videos: [], awaitingClassification: 1028 });
    expect(world.youtube.calls).toHaveLength(3);

    const stored = (await store.loadList())?.videos ?? [];
    expect(stored.filter((v) => v.enrichment === "found")).toHaveLength(known.size);
    expect(stored.filter((v) => v.enrichment === "not-found")).toHaveLength(1200 - known.size);
    expect((await store.loadDetails(ids)).size).toBe(known.size);
  });
});
