// `POST /classify` against the stand-in labeller (`scriptedLabeller`) and the stores: the memory store for what a pass
// does, the KV store on `KvFake` for how many KV calls it costs. Nothing reaches Gemini.
import { type ApiError, type ClassifyResponse, type Genre, LABELS_VERSION, type Video } from "shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { storedVideo, T0 } from "../../shared/src/importTestBuilders";
import { handleClassify } from "./classify";
import type { AccountContext, Deps } from "./deps";
import type { Env } from "./env";
import { KvFake } from "./kvFake";
import { type Labeller, type LabelResult, VIDEOS_PER_LABEL_CALL } from "./labeller";
import { type LabellerScript, type ScriptedLabeller, scriptedLabeller, stableLabels } from "./labellerFake";
import type { AccountStore } from "./store";
import { openKvStore } from "./storeKv";
import { createMemoryStores, openMemoryStore } from "./storeMemory";
import { sampleDetails } from "./youtubeFake";

const ALICE = "alice@example.com";
const LABEL_FIELDS = ["genre", "subTopics", "format", "energy", "summary"] as const;

afterEach(() => {
  vi.restoreAllMocks();
});

function contextFor(deps: Deps): AccountContext {
  return {
    request: new Request("https://worker.example.com/classify", { method: "POST" }),
    deps,
    body: undefined,
    email: ALICE,
    params: {},
  };
}

function depsOver(openStore: Deps["openStore"], labeller: Labeller): Deps {
  return {
    env: {} as Env,
    now: () => new Date("2026-12-05T12:00:00.000Z"),
    openStore,
    youtube: { fetchDetails: () => Promise.reject(new Error("no YouTube in these tests")) },
    fetcher: () => Promise.reject(new Error("no network in tests")),
    labeller,
  };
}

/** A memory-backed world: `deps` for the handler, `store` to look inside, and the scripted labeller. */
function memoryWorld(script: LabellerScript = {}, wrap?: (inner: ScriptedLabeller, store: AccountStore) => Labeller) {
  const stores = createMemoryStores();
  const inner = scriptedLabeller(script);
  const store = openMemoryStore(stores, ALICE);
  const labeller = wrap === undefined ? inner : wrapping(inner, store, wrap);
  return { labeller: inner, deps: depsOver((email) => openMemoryStore(stores, email), labeller), store };
}

/** `wrap` is given the store once it has opened; the labeller it builds is used from then on. */
function wrapping(inner: ScriptedLabeller, store: Promise<AccountStore>, wrap: (inner: ScriptedLabeller, store: AccountStore) => Labeller): Labeller {
  return { label: async (videos) => wrap(inner, await store).label(videos) };
}

/** A KV-backed world on a fake KV, with its counters. */
function kvWorld(script: LabellerScript = {}) {
  const kv = new KvFake();
  const labeller = scriptedLabeller(script);
  return { kv, labeller, deps: depsOver((email) => openKvStore(kv, email, 0), labeller), store: openKvStore(kv, ALICE, 0) };
}

function idsOf(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `v${String(i).padStart(5, "0")}`);
}

function waiting(id: string, over: Partial<Video> = {}): Video {
  return storedVideo(id, { enrichment: "found", ...over });
}

async function run(deps: Deps): Promise<{ status: number; body: ClassifyResponse & ApiError }> {
  const response = await handleClassify(contextFor(deps));
  return { status: response.status, body: (await response.json()) as ClassifyResponse & ApiError };
}

async function seed(store: AccountStore, videos: Video[]): Promise<void> {
  await store.saveList({ videos, updatedAt: T0, lastImportedAt: T0 });
}

async function stored(store: AccountStore): Promise<Video[]> {
  return (await store.loadList())?.videos ?? [];
}

function labelsOf(video: Video | undefined) {
  return LABEL_FIELDS.map((field) => video?.[field]);
}

describe("a pass with nothing to do", () => {
  it.each<[string, Video[] | null]>([
    ["a list with nothing waiting", [waiting("aaa", { classification: "done", labelsVersion: LABELS_VERSION }), storedVideo("bbb"), waiting("ccc", { enrichment: "not-found", unavailable: true })]],
    ["an account that has never imported", null],
  ])("answers finished for %s, calling no one and writing nothing", async (_name, videos) => {
    const world = kvWorld();
    if (videos !== null) await seed(await world.store, videos);
    world.kv.resetCounts();
    const { status, body } = await run(world.deps);
    expect(status).toBe(200);
    expect(body).toEqual({ handled: 0, remaining: 0, videos: [], next: { action: "finished" } });
    expect(world.labeller.calls).toEqual([]);
    expect(world.kv.writes).toBe(0);
  });
});

describe("a pass that labels", () => {
  it("labels three waiting videos and gives the labeller each one's title, channel, category, tags and description", async () => {
    const world = memoryWorld();
    const store = await world.store;
    await seed(store, [
      waiting("aaa", { channelName: "A channel" }),
      waiting("bbb"),
      waiting("ccc", { title: "Third" }),
    ]);
    await store.saveDetails(
      new Map([
        ["aaa", sampleDetails({ categoryId: "27", tags: ["one", "two"], description: "About aaa." })],
        ["bbb", sampleDetails({ categoryId: "9999", tags: undefined, description: "About bbb." })],
      ]),
    );
    const { status, body } = await run(world.deps);

    expect(status).toBe(200);
    expect(world.labeller.inputs).toEqual([
      [
        { id: "aaa", title: "Title of aaa", channel: "A channel", category: "Education", tags: ["one", "two"], description: "About aaa." },
        { id: "bbb", title: "Title of bbb", tags: [], description: "About bbb." },
        { id: "ccc", title: "Third", tags: [], description: "" },
      ],
    ]);
    expect(world.labeller.inputs[0][1]).not.toHaveProperty("category");
    expect(world.labeller.inputs[0][1]).not.toHaveProperty("channel");

    const videos = await stored(store);
    expect(videos.map((v) => v.classification)).toEqual(["done", "done", "done"]);
    for (const video of videos) {
      const labels = stableLabels(video.id);
      expect(labelsOf(video)).toEqual([labels.genre, labels.subTopics, labels.format, labels.energy, labels.summary]);
    }
    expect(body).toEqual({ handled: 3, remaining: 0, videos, next: { action: "finished" } });
  });

  it("sends the first 100 of 250 in list order, answers more, and three passes finish the list without a repeat", async () => {
    const ids = idsOf(250);
    const world = memoryWorld();
    const store = await world.store;
    await seed(store, ids.map((id) => waiting(id)));

    const first = (await run(world.deps)).body;
    expect(world.labeller.calls[0]).toEqual(ids.slice(0, VIDEOS_PER_LABEL_CALL));
    expect([first.handled, first.remaining, first.videos.length, first.next]).toEqual([100, 150, 100, { action: "more" }]);
    expect(first.videos.map((v) => v.id)).toEqual(ids.slice(0, 100));

    const second = (await run(world.deps)).body;
    const third = (await run(world.deps)).body;
    expect([second.handled, second.remaining, second.next.action]).toEqual([100, 50, "more"]);
    expect([third.handled, third.remaining, third.next.action]).toEqual([50, 0, "finished"]);
    expect(world.labeller.calls.map((call) => call.length)).toEqual([100, 100, 50]);
    expect(world.labeller.calls.flat()).toEqual(ids);
    expect((await stored(store)).every((v) => v.classification === "done")).toBe(true);

    expect((await run(world.deps)).body).toEqual({ handled: 0, remaining: 0, videos: [], next: { action: "finished" } });
    expect(world.labeller.calls).toHaveLength(3);
  });

  it("sends only videos that wait: not-found, unenriched, done, failed and unavailable ones never go", async () => {
    const world = memoryWorld();
    const store = await world.store;
    await seed(store, [
      storedVideo("gone", { enrichment: "not-found", unavailable: true }),
      storedVideo("plain"),
      waiting("done", { classification: "done", labelsVersion: LABELS_VERSION }),
      waiting("failed", { classification: "failed", labelsVersion: LABELS_VERSION }),
      waiting("hidden-away", { unavailable: true }),
      waiting("ok1"),
      waiting("ok2"),
    ]);
    const { body } = await run(world.deps);
    expect(world.labeller.calls).toEqual([["ok1", "ok2"]]);
    expect(body.videos.map((v) => v.id)).toEqual(["ok1", "ok2"]);
    expect(body).toMatchObject({ handled: 2, remaining: 0 });
    const videos = await stored(store);
    expect(videos.map((v) => v.classification)).toEqual([undefined, undefined, "done", "failed", undefined, "done", "done"]);
    expect(videos[3]).not.toHaveProperty("genre");
  });

  it("labels again every video labelled done under the old genre list, stores the new labels with the current version, and then has nothing left", async () => {
    const world = kvWorld();
    const store = await world.store;
    // "Gaming" is a label from the old list: not a `Genre` any more, so it is cast here and nowhere else.
    const old = (id: string) => waiting(id, { classification: "done", genre: "Gaming" as Genre, subTopics: ["old"], format: "Vlog", energy: "Light", summary: "Labelled before." });
    await seed(store, [old("aaa"), old("bbb"), old("ccc")]);
    await store.saveDetails(new Map([["bbb", sampleDetails({ description: "About bbb." })]]));
    world.kv.resetCounts();

    const first = (await run(world.deps)).body;
    expect(world.labeller.calls).toEqual([["aaa", "bbb", "ccc"]]);
    expect(first).toMatchObject({ handled: 3, remaining: 0, next: { action: "finished" } });
    const videos = await stored(store);
    for (const video of videos) {
      expect(video).toMatchObject({ classification: "done", labelsVersion: LABELS_VERSION, ...stableLabels(video.id) });
    }

    world.kv.resetCounts();
    expect((await run(world.deps)).body).toEqual({ handled: 0, remaining: 0, videos: [], next: { action: "finished" } });
    expect(world.labeller.calls).toHaveLength(1);
    expect(world.kv.writes).toBe(0);
  });

  it("sends a video marked failed under the old list again, and never one labelled under the current list", async () => {
    const world = memoryWorld({ unanswered: ["bbb"] });
    const store = await world.store;
    await seed(store, [
      waiting("aaa", { classification: "failed" }),
      waiting("bbb", { classification: "failed" }),
      waiting("ccc", { classification: "done", labelsVersion: LABELS_VERSION }),
      waiting("ddd", { classification: "failed", labelsVersion: LABELS_VERSION }),
    ]);
    const { body } = await run(world.deps);
    expect(world.labeller.calls).toEqual([["aaa", "bbb"]]);
    expect(body).toMatchObject({ handled: 2, remaining: 0, next: { action: "finished" } });
    const videos = await stored(store);
    expect(videos.map((v) => [v.id, v.classification, v.labelsVersion])).toEqual([
      ["aaa", "done", LABELS_VERSION],
      ["bbb", "failed", LABELS_VERSION],
      ["ccc", "done", LABELS_VERSION],
      ["ddd", "failed", LABELS_VERSION],
    ]);
    // Failed under the current version: not sent again either.
    await run(world.deps);
    expect(world.labeller.calls).toHaveLength(1);
  });

  it("counts the old-version videos still waiting after a pass that labelled only a batch of them", async () => {
    const ids = idsOf(150);
    const world = memoryWorld();
    const store = await world.store;
    await seed(store, ids.map((id) => waiting(id, { classification: "done" })));
    expect(JSON.parse(await store.libraryResponseText()).awaitingClassification).toBe(150);

    const first = (await run(world.deps)).body;
    expect([first.handled, first.remaining, first.next.action]).toEqual([100, 50, "more"]);
    expect(JSON.parse(await store.libraryResponseText()).awaitingClassification).toBe(50);

    const second = (await run(world.deps)).body;
    expect([second.handled, second.remaining, second.next.action]).toEqual([50, 0, "finished"]);
    expect(JSON.parse(await store.libraryResponseText()).awaitingClassification).toBe(0);
    expect(world.labeller.calls.flat()).toEqual(ids);
  });

  it("marks a video the labeller left out as failed, with no label fields, and labels the others", async () => {
    const world = memoryWorld({ unanswered: ["bbb"] });
    const store = await world.store;
    await seed(store, [waiting("aaa"), waiting("bbb"), waiting("ccc")]);
    const { body } = await run(world.deps);
    expect(body).toMatchObject({ handled: 3, remaining: 0, next: { action: "finished" } });
    const videos = await stored(store);
    expect(videos.map((v) => v.classification)).toEqual(["done", "failed", "done"]);
    for (const field of LABEL_FIELDS) expect(videos[1]).not.toHaveProperty(field);
    expect(videos[0].genre).toBe(stableLabels("aaa").genre);
    // A failed video is never sent again.
    await run(world.deps);
    expect(world.labeller.calls).toHaveLength(1);
  });

  it("keeps what else the video has, and the list's own dates", async () => {
    const world = memoryWorld();
    const store = await world.store;
    const before = waiting("aaa", { channelName: "C", position: 7, viewCount: 5, lengthSeconds: 321, watched: true });
    await store.saveList({ videos: [before], updatedAt: T0, lastImportedAt: "2026-01-02T00:00:00.000Z" });
    await store.saveArchive([storedVideo("old")]);
    await run(world.deps);
    const list = await store.loadList();
    expect(list).toMatchObject({ updatedAt: T0, lastImportedAt: "2026-01-02T00:00:00.000Z" });
    expect(list?.videos[0]).toEqual({ ...before, ...stableLabels("aaa"), classification: "done", labelsVersion: LABELS_VERSION });
    expect(await store.loadArchive()).toEqual([storedVideo("old")]);
  });

  it("labels a repeated id on the list without throwing, sending it once", async () => {
    const world = memoryWorld();
    const store = await world.store;
    await seed(store, [waiting("aaa"), waiting("bbb"), waiting("aaa")]);
    const { body } = await run(world.deps);
    expect(world.labeller.calls).toEqual([["aaa", "bbb"]]);
    expect(body).toMatchObject({ handled: 3, remaining: 0, next: { action: "finished" } });
    expect((await stored(store)).map((v) => v.classification)).toEqual(["done", "done", "done"]);
  });
});

describe("an answer that cannot be used", () => {
  it("asks once more with the same videos and stores the labels of the second answer", async () => {
    const world = memoryWorld({ fail: [{ ok: false, reason: "unusable" }] });
    const store = await world.store;
    await seed(store, [waiting("aaa"), waiting("bbb")]);
    const { body } = await run(world.deps);
    expect(world.labeller.calls).toEqual([
      ["aaa", "bbb"],
      ["aaa", "bbb"],
    ]);
    expect(body).toMatchObject({ handled: 2, remaining: 0, next: { action: "finished" } });
    expect((await stored(store)).map((v) => v.classification)).toEqual(["done", "done"]);
  });

  it("marks the whole batch failed after two in a row, and answers more while videos remain", async () => {
    const ids = idsOf(VIDEOS_PER_LABEL_CALL + 5);
    const world = memoryWorld({ fail: [{ ok: false, reason: "unusable" }, { ok: false, reason: "unusable" }] });
    const store = await world.store;
    await seed(store, ids.map((id) => waiting(id)));
    const { body } = await run(world.deps);
    expect(world.labeller.calls).toHaveLength(2);
    expect(body).toMatchObject({ handled: 100, remaining: 5, next: { action: "more" } });
    expect(body.videos.every((v) => v.classification === "failed")).toBe(true);
    const videos = await stored(store);
    expect(videos.filter((v) => v.classification === "failed")).toHaveLength(100);
    expect(videos.slice(100).map((v) => v.classification)).toEqual(Array(5).fill(undefined));

    // The next pass, whose labeller answers, takes the five that were not in the failed call.
    const next = (await run(world.deps)).body;
    expect(next).toMatchObject({ handled: 5, remaining: 0, next: { action: "finished" } });
    expect(world.labeller.calls[2]).toEqual(ids.slice(100));
  });

  it("answers finished when the failed batch was all that waited", async () => {
    const world = memoryWorld({ fail: { ok: false, reason: "unusable" } });
    const store = await world.store;
    await seed(store, [waiting("aaa")]);
    const { body } = await run(world.deps);
    expect(body).toMatchObject({ handled: 1, remaining: 0, next: { action: "finished" } });
    expect((await stored(store))[0].classification).toBe("failed");
  });
});

describe("a pass the labeller does not answer", () => {
  it.each<[string, Exclude<LabelResult, { ok: true }>, ClassifyResponse["next"]]>([
    ["busy with a delay", { ok: false, reason: "busy", retryAfterSeconds: 17 }, { action: "retry", reason: "busy", afterSeconds: 17 }],
    ["minute-limit", { ok: false, reason: "minute-limit", retryAfterSeconds: 60 }, { action: "retry", reason: "minute-limit", afterSeconds: 60 }],
    ["daily-limit", { ok: false, reason: "daily-limit" }, { action: "daily-limit" }],
  ])("%s changes nothing and says what to do next", async (_name, fail, next) => {
    const world = kvWorld({ fail });
    const store = await world.store;
    const videos = [waiting("aaa"), waiting("bbb"), waiting("ccc", { classification: "done", labelsVersion: LABELS_VERSION })];
    await seed(store, videos);
    const before = await store.loadList();
    world.kv.resetCounts();
    const { status, body } = await run(world.deps);
    expect(status).toBe(200);
    expect(body).toEqual({ handled: 0, remaining: 2, videos: [], next });
    expect(world.labeller.calls).toHaveLength(1);
    expect(world.kv.writes).toBe(0);
    expect(await store.loadList()).toEqual(before);
  });

  it("answers retry, marking nothing, when the second call after an unusable one is busy", async () => {
    const world = kvWorld({ fail: [{ ok: false, reason: "unusable" }, { ok: false, reason: "busy", retryAfterSeconds: 30 }] });
    const store = await world.store;
    await seed(store, [waiting("aaa")]);
    world.kv.resetCounts();
    const { body } = await run(world.deps);
    expect(world.labeller.calls).toHaveLength(2);
    expect(body).toEqual({ handled: 0, remaining: 1, videos: [], next: { action: "retry", reason: "busy", afterSeconds: 30 } });
    expect(world.kv.writes).toBe(0);
    expect((await stored(store))[0].classification).toBeUndefined();
  });

  it("answers the error labelling-unavailable when the labeller refuses, marking nothing, without its message", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const world = kvWorld({ fail: { ok: false, reason: "refused", message: "Key abc-secret was refused." } });
    const store = await world.store;
    await seed(store, [waiting("aaa")]);
    world.kv.resetCounts();
    const { status, body } = await run(world.deps);
    expect(status).toBe(503);
    expect(body.code).toBe("labelling-unavailable");
    expect(JSON.stringify(body)).not.toContain("abc-secret");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(world.kv.writes).toBe(0);
    expect((await stored(store))[0].classification).toBeUndefined();
  });

  it("lets a programming error from the labeller reach the router, changing nothing", async () => {
    const broken: Labeller = {
      label: async () => {
        throw new Error("boom");
      },
    };
    const stores = createMemoryStores();
    const store = await openMemoryStore(stores, ALICE);
    await seed(store, [waiting("aaa")]);
    await expect(handleClassify(contextFor(depsOver((email) => openMemoryStore(stores, email), broken)))).rejects.toThrow("boom");
    expect((await stored(store))[0].classification).toBeUndefined();
  });
});

describe("an import while the labeller works", () => {
  it("keeps the new video, the removal and another device's label, and labels the rest", async () => {
    const world = memoryWorld({}, (inner, store) => ({
      async label(videos) {
        const result = await inner.label(videos);
        // The labeller "runs" for seconds: meanwhile an import adds ddd, drops bbb, and another device labels ccc.
        const now = (await store.loadList()) as NonNullable<Awaited<ReturnType<AccountStore["loadList"]>>>;
        const other: Partial<Video> = { genre: "Kids", subTopics: ["other"], format: "Vlog", energy: "Light", summary: "By another device.", classification: "done", labelsVersion: LABELS_VERSION };
        const videos2 = now.videos
          .filter((v) => v.id !== "bbb")
          .map((v) => (v.id === "ccc" ? { ...v, ...other } : v));
        await store.saveList({ ...now, videos: [...videos2, waiting("ddd")], updatedAt: "2026-02-01T00:00:00.000Z" });
        return result;
      },
    }));
    const store = await world.store;
    await seed(store, [waiting("aaa"), waiting("bbb"), waiting("ccc"), waiting("eee")]);
    const { body } = await run(world.deps);

    const videos = await stored(store);
    expect(videos.map((v) => [v.id, v.classification])).toEqual([
      ["aaa", "done"],
      ["ccc", "done"],
      ["eee", "done"],
      ["ddd", undefined],
    ]);
    expect(videos[1].summary).toBe("By another device.");
    expect(videos[1].genre).toBe("Kids");
    expect(videos[0].genre).toBe(stableLabels("aaa").genre);
    expect((await store.loadList())?.updatedAt).toBe("2026-02-01T00:00:00.000Z");
    expect(body.videos.map((v) => v.id)).toEqual(["aaa", "eee"]);
    expect(body).toMatchObject({ handled: 2, remaining: 1, next: { action: "more" } });
  });

  it("answers handled 0 with the other device's labels, and writes nothing, when it labelled the whole batch meanwhile", async () => {
    const kvStore = kvWorld();
    const store = await kvStore.store;
    await seed(store, [waiting("aaa"), waiting("bbb")]);
    const other: Partial<Video> = { genre: "Kids", subTopics: ["other"], format: "Vlog", energy: "Light", summary: "By another device.", classification: "done", labelsVersion: LABELS_VERSION };
    const deps = depsOver(kvStore.deps.openStore, {
      async label(videos) {
        const now = (await store.loadList()) as NonNullable<Awaited<ReturnType<AccountStore["loadList"]>>>;
        await store.saveList({ ...now, videos: [...now.videos.map((v) => ({ ...v, ...other })), waiting("ccc")] });
        return kvStore.labeller.label(videos);
      },
    });
    kvStore.kv.resetCounts();
    const { body } = await run(deps);
    expect(kvStore.kv.writes).toBe(1); // the other device's save; the pass itself writes nothing
    expect(body).toMatchObject({ handled: 0, remaining: 1, next: { action: "more" } });
    expect(body.videos.map((v) => [v.id, v.genre, v.summary, v.classification])).toEqual([
      ["aaa", "Kids", "By another device.", "done"],
      ["bbb", "Kids", "By another device.", "done"],
    ]);
  });

  it("answers finished, handled 0, with the other device's labels when it labelled everything meanwhile", async () => {
    const kvStore = kvWorld();
    const store = await kvStore.store;
    await seed(store, [waiting("aaa")]);
    const deps = depsOver(kvStore.deps.openStore, {
      async label(videos) {
        const now = (await store.loadList()) as NonNullable<Awaited<ReturnType<AccountStore["loadList"]>>>;
        await store.saveList({ ...now, videos: now.videos.map((v) => ({ ...v, summary: "By another device.", classification: "done", labelsVersion: LABELS_VERSION })) });
        return kvStore.labeller.label(videos);
      },
    });
    kvStore.kv.resetCounts();
    const { body } = await run(deps);
    expect(kvStore.kv.writes).toBe(1);
    expect(body).toMatchObject({ handled: 0, remaining: 0, next: { action: "finished" } });
    expect(body.videos.map((v) => [v.id, v.summary])).toEqual([["aaa", "By another device."]]);
  });

  it("answers handled 0 and no videos when every video of the batch was removed meanwhile (a failure for the app when next is more)", async () => {
    const kvStore = kvWorld();
    const store = await kvStore.store;
    await seed(store, [waiting("aaa")]);
    const deps = depsOver(kvStore.deps.openStore, {
      async label(videos) {
        await store.saveList({ videos: [waiting("zzz")], updatedAt: T0, lastImportedAt: T0 });
        return kvStore.labeller.label(videos);
      },
    });
    kvStore.kv.resetCounts();
    const { body } = await run(deps);
    expect(kvStore.kv.writes).toBe(1); // only the test's own save of the new list
    expect(body).toEqual({ handled: 0, remaining: 1, videos: [], next: { action: "more" } });
    expect((await stored(store)).map((v) => [v.id, v.classification])).toEqual([["zzz", undefined]]);
  });
});

describe("the KV calls of a pass", () => {
  it("are at most 6 reads and 1 write", async () => {
    const world = kvWorld();
    const store = await world.store;
    const ids = idsOf(VIDEOS_PER_LABEL_CALL + 20);
    await seed(store, ids.map((id) => waiting(id)));
    await store.saveDetails(new Map(ids.map((id) => [id, sampleDetails()])));
    world.kv.resetCounts();
    const { body } = await run(world.deps);
    expect(body).toMatchObject({ handled: 100, remaining: 20 });
    expect(world.kv.reads).toBe(6);
    expect(world.kv.writes).toBe(1);
    expect(world.kv.putLog.map(([key]) => key.split(":").slice(2).join(":"))).toEqual(["list"]);
  });

  it("stay at 6 reads and 1 write when the labeller is asked twice", async () => {
    const world = kvWorld({ fail: [{ ok: false, reason: "unusable" }] });
    const store = await world.store;
    await seed(store, [waiting("aaa")]);
    await store.saveDetails(new Map([["aaa", sampleDetails()]]));
    world.kv.resetCounts();
    await run(world.deps);
    expect(world.kv.reads).toBe(6);
    expect(world.kv.writes).toBe(1);
  });
});
