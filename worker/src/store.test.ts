// One set of tests for the storage contract (`store.ts`), run against the KV-backed store (on `KvFake`) and the
// in-memory store alike, so the one handlers' tests are built on cannot drift from the one that is deployed. The KV
// store alone has the retry after a rate-limited write and the call counts the header comment of `store.ts` promises.
import { appendImportLogEntry, emptyImportLog, mergeImport, type Video, type YouTubeDetails } from "shared";
import { describe, expect, it } from "vitest";
import { payloadOf, storedVideo, T0, T1 } from "../../shared/src/importTestBuilders";
import { KV_RATE_LIMITED_MESSAGE, KvFake } from "./kvFake";
import { type AccountStore, accountKey, applyMarks, libraryResponseOf, type StoredList } from "./store";
import { type KvBinding, openKvStore } from "./storeKv";
import { createMemoryStores, openMemoryStore } from "./storeMemory";

const ALICE = "alice@example.com";
const BOB = "bob@example.com";

/** A way of opening the stores of any number of accounts over one shared backing. */
interface Backing {
  open(email: string): Promise<AccountStore>;
}

function kvBacking(): Backing & { kv: KvFake } {
  const kv = new KvFake();
  return { kv, open: (email) => openKvStore(kv, email, 0) };
}

function memoryBacking(): Backing {
  const stores = createMemoryStores();
  return { open: (email) => openMemoryStore(stores, email) };
}

function listOf(videos: Video[], over: Partial<StoredList> = {}): StoredList {
  return { videos, updatedAt: T0, lastImportedAt: T0, ...over };
}

function detailsOf(over: Partial<YouTubeDetails> = {}): YouTubeDetails {
  return {
    uploadedAt: "2020-05-06T07:08:09.000Z",
    lengthSeconds: 600,
    categoryId: "27",
    tags: ["one", "two"],
    description: "A description, with\nnewlines and \"quotes\".",
    viewCount: 1234,
    language: "en",
    topicCategories: ["https://en.wikipedia.org/wiki/Knowledge"],
    ...over,
  };
}

const THREE = [storedVideo("aaa"), storedVideo("bbb", { enrichment: "found" }), storedVideo("ccc")];

describe.each([
  ["the KV-backed store", kvBacking],
  ["the in-memory store", memoryBacking],
])("%s", (_name, makeBacking) => {
  it("answers an account that has stored nothing with empty values", async () => {
    const store = await makeBacking().open(ALICE);
    expect(await store.loadList()).toBeNull();
    expect(await store.libraryResponseText()).toBe('{"awaitingEnrichment":0,"awaitingClassification":0}');
    expect(await store.loadArchive()).toEqual([]);
    expect(await store.loadLog()).toEqual(emptyImportLog());
    expect(await store.loadDetails(["aaa"])).toEqual(new Map());
    expect(await store.loadDescriptions(["aaa"])).toEqual(new Map());
  });

  it("loads the list it saved, in order, and counts the videos still waiting for details", async () => {
    const store = await makeBacking().open(ALICE);
    const list = listOf(THREE);
    await store.saveList(list);
    expect(await store.loadList()).toEqual(list);
    expect(JSON.parse(await store.libraryResponseText())).toEqual({
      library: { videos: THREE, updatedAt: T0, lastImportedAt: T0 },
      awaitingEnrichment: 2,
      awaitingClassification: 1,
    });
  });

  it("counts the videos waiting for labels: found and not yet labelled", async () => {
    const store = await makeBacking().open(ALICE);
    await store.saveList(
      listOf([
        storedVideo("aaa", { enrichment: "found" }),
        storedVideo("bbb", { enrichment: "found", classification: "done" }),
        storedVideo("ccc", { enrichment: "found", classification: "failed" }),
        storedVideo("ddd", { enrichment: "not-found" }),
        storedVideo("eee"),
      ]),
    );
    const body = JSON.parse(await store.libraryResponseText());
    expect([body.awaitingEnrichment, body.awaitingClassification]).toEqual([1, 1]);
  });

  it("keeps a list without lastImportedAt without one", async () => {
    const store = await makeBacking().open(ALICE);
    await store.saveList({ videos: [], updatedAt: T0 });
    expect(await store.loadList()).toEqual({ videos: [], updatedAt: T0 });
  });

  it("returns the text GET /library sends exactly as the list was saved", async () => {
    const store = await makeBacking().open(ALICE);
    const list = listOf(THREE);
    await store.saveList(list);
    expect(await store.libraryResponseText()).toBe(JSON.stringify(libraryResponseOf(list)));
  });

  it("never shares a value with what it stores", async () => {
    const store = await makeBacking().open(ALICE);
    const list = listOf([storedVideo("aaa")]);
    await store.saveList(list);
    list.videos[0].title = "changed after saving";
    const loaded = await store.loadList();
    expect(loaded?.videos[0].title).toBe("Title of aaa");
    if (loaded) loaded.videos[0].title = "changed after loading";
    expect((await store.loadList())?.videos[0].title).toBe("Title of aaa");
  });

  it("keeps the archive and the log apart from the list", async () => {
    const store = await makeBacking().open(ALICE);
    await store.saveList(listOf(THREE));
    expect(await store.loadArchive()).toEqual([]);
    const archive = [storedVideo("old", { watched: true })];
    await store.saveArchive(archive);
    expect(await store.loadArchive()).toEqual(archive);
    expect((await store.loadList())?.videos).toEqual(THREE);
  });

  it("applies a mark over the stored list on every read", async () => {
    const store = await makeBacking().open(ALICE);
    await store.saveList(listOf(THREE));
    await store.saveMark("bbb", { watched: true, hidden: false });
    expect((await store.loadList())?.videos.map((v) => [v.id, v.watched, v.hidden])).toEqual([
      ["aaa", false, false],
      ["bbb", true, false],
      ["ccc", false, false],
    ]);
    expect(JSON.parse(await store.libraryResponseText()).library.videos[1].watched).toBe(true);
    await store.saveMark("bbb", { watched: false, hidden: true });
    expect((await store.loadList())?.videos[1]).toMatchObject({ watched: false, hidden: true });
  });

  it("keeps a mark made by another request while this one saves an older copy of the list", async () => {
    const backing = makeBacking();
    const pass = await backing.open(ALICE);
    await pass.saveList(listOf(THREE));
    // An enrichment pass loads the list; meanwhile the phone marks a video; then the pass saves what it loaded.
    const loaded = await pass.loadList();
    const phone = await backing.open(ALICE);
    await phone.saveMark("aaa", { watched: true, hidden: false });
    await pass.saveList(loaded as StoredList);
    for (const store of [pass, await backing.open(ALICE)]) {
      expect((await store.loadList())?.videos[0].watched).toBe(true);
      expect(JSON.parse(await store.libraryResponseText()).library.videos[0].watched).toBe(true);
    }
  });

  it("marks a video that is not on the list without changing the list", async () => {
    const store = await makeBacking().open(ALICE);
    await store.saveList(listOf(THREE));
    await store.saveMark("elsewhere", { watched: true, hidden: true });
    expect((await store.loadList())?.videos).toEqual(THREE);
  });

  it("appends to the log and reads it back in order", async () => {
    const store = await makeBacking().open(ALICE);
    const first = mergeImport(null, payloadOf([{ id: "aaa" }, { id: "bbb" }]), T0);
    const log1 = appendImportLogEntry(await store.loadLog(), payloadOf([{ id: "aaa" }, { id: "bbb" }]), first, "tab");
    await store.saveLog(log1);
    const second = mergeImport(first.library, payloadOf([{ id: "bbb" }, { id: "ccc" }]), T1);
    const log2 = appendImportLogEntry(await store.loadLog(), payloadOf([{ id: "bbb" }, { id: "ccc" }]), second, "paste");
    await store.saveLog(log2);
    const read = await store.loadLog();
    expect(read).toEqual(log2);
    expect(read.entries.map((entry) => [entry.importedAt, entry.via, entry.kind])).toEqual([
      [T0, "tab", "full"],
      [T1, "paste", "changes"],
    ]);
  });

  it("saves details for a set of ids and reads them back without descriptions", async () => {
    const store = await makeBacking().open(ALICE);
    const aaa = detailsOf();
    const bbb = detailsOf({ categoryId: "10", tags: undefined, viewCount: undefined, language: undefined });
    await store.saveDetails(
      new Map([
        ["aaa", aaa],
        ["bbb", bbb],
      ]),
    );
    const { description: _a, ...aaaStored } = aaa;
    const { description: _b, ...bbbStored } = bbb;
    const found = await store.loadDetails(["bbb", "aaa", "zzz"]);
    expect([...found.keys()].sort()).toEqual(["aaa", "bbb"]);
    expect(found.get("aaa")).toEqual(aaaStored);
    expect(found.get("bbb")).toEqual(bbbStored);
    expect(found.get("aaa")).not.toHaveProperty("description");
    expect(await store.loadDescriptions(["aaa", "bbb", "zzz"])).toEqual(
      new Map([
        ["aaa", aaa.description],
        ["bbb", bbb.description],
      ]),
    );
  });

  it("adds details in a later save, keeps the earlier ones and replaces a video fetched again", async () => {
    const store = await makeBacking().open(ALICE);
    await store.saveDetails(new Map([["aaa", detailsOf({ description: "first" })]]));
    await store.saveDetails(
      new Map([
        ["bbb", detailsOf({ description: "second" })],
        ["aaa", detailsOf({ description: "fetched again", viewCount: 99 })],
      ]),
    );
    await store.saveDetails(new Map());
    const details = await store.loadDetails(["aaa", "bbb"]);
    expect(details.get("aaa")?.viewCount).toBe(99);
    expect(details.get("bbb")?.viewCount).toBe(1234);
    expect(await store.loadDescriptions(["aaa", "bbb"])).toEqual(
      new Map([
        ["aaa", "fetched again"],
        ["bbb", "second"],
      ]),
    );
  });

  it("keeps two accounts apart, and treats one email's spellings as one account", async () => {
    const backing = makeBacking();
    const alice = await backing.open(ALICE);
    const bob = await backing.open(BOB);
    await alice.saveList(listOf(THREE));
    await alice.saveArchive([storedVideo("old")]);
    await alice.saveMark("aaa", { watched: true, hidden: true });
    await alice.saveLog(appendImportLogEntry(emptyImportLog(), payloadOf([{ id: "aaa" }]), mergeImport(null, payloadOf([{ id: "aaa" }]), T0), "tab"));
    await alice.saveDetails(new Map([["aaa", detailsOf()]]));

    expect(await bob.loadList()).toBeNull();
    expect(await bob.libraryResponseText()).toBe('{"awaitingEnrichment":0,"awaitingClassification":0}');
    expect(await bob.loadArchive()).toEqual([]);
    expect(await bob.loadLog()).toEqual(emptyImportLog());
    expect(await bob.loadDetails(["aaa"])).toEqual(new Map());
    expect(await bob.loadDescriptions(["aaa"])).toEqual(new Map());

    await bob.saveList(listOf([storedVideo("mine")]));
    expect((await alice.loadList())?.videos).toEqual(applyMarks(listOf(THREE), new Map([["aaa", { watched: true, hidden: true }]])).videos);

    const sameAlice = await backing.open("  Alice@Example.COM ");
    expect((await sameAlice.loadList())?.videos.map((v) => v.id)).toEqual(["aaa", "bbb", "ccc"]);
  });
});

describe("the KV-backed store alone", () => {
  it("never puts an email, or anything of one, in a key", async () => {
    const { kv, open } = kvBacking();
    const store = await open(ALICE);
    await store.saveList(listOf(THREE));
    await store.saveMark("aaa", { watched: true, hidden: false });
    await store.saveDetails(new Map([["aaa", detailsOf()]]));
    const prefix = await accountKey(ALICE);
    expect(prefix).toMatch(/^a:[0-9a-f]{64}$/);
    expect(kv.keys()).toEqual(
      ["details", "desc:0", "list", "marks"].map((name) => `${prefix}:${name}`).sort(),
    );
    expect(kv.keys().join()).not.toContain("alice");
  });

  it("tries a write that KV refused for the same-key rate once more, and succeeds", async () => {
    const { kv, open } = kvBacking();
    const store = await open(ALICE);
    kv.refuseNextPuts(1);
    await store.saveArchive([storedVideo("old")]);
    expect(kv.putLog.map(([, outcome]) => outcome)).toEqual(["refused", "accepted"]);
    expect(await store.loadArchive()).toEqual([storedVideo("old")]);
  });

  it("waits before the retry", async () => {
    const kv = new KvFake();
    const store = await openKvStore(kv, ALICE, 40);
    kv.refuseNextPuts(1);
    const start = performance.now();
    await store.saveLog(emptyImportLog());
    expect(performance.now() - start).toBeGreaterThanOrEqual(35);
  });

  it("gives up after the one retry, with KV's own error", async () => {
    const { kv, open } = kvBacking();
    const store = await open(ALICE);
    kv.refuseNextPuts(2);
    await expect(store.saveArchive([])).rejects.toThrow(KV_RATE_LIMITED_MESSAGE);
    expect(kv.putLog).toHaveLength(2);
    expect(kv.writes).toBe(0);
  });

  it("does not retry a failure that is not the rate limit", async () => {
    const kv = new KvFake();
    const failing: KvBinding = {
      get: (key, type) => kv.get(key, type),
      getWithMetadata: (key, type) => kv.getWithMetadata(key, type),
      put: async () => {
        throw new Error("KV PUT failed: 503");
      },
    };
    const store = await openKvStore(failing, ALICE, 0);
    await expect(store.saveArchive([])).rejects.toThrow("503");
  });

  // The KV calls per route, as the header comment of store.ts counts them (reads + writes), replaying what each
  // handler's documented sequence of store calls does.
  describe("counts KV calls as the header comment of store.ts says", () => {
    async function seeded() {
      const backing = kvBacking();
      const store = await backing.open(ALICE);
      await store.saveList(listOf(THREE));
      await store.saveDetails(new Map([["aaa", detailsOf()]]));
      backing.kv.resetCounts();
      return { kv: backing.kv, store: await backing.open(ALICE) };
    }

    it("GET /library: 2 reads, no write", async () => {
      const { kv, store } = await seeded();
      await store.libraryResponseText();
      expect([kv.reads, kv.writes]).toEqual([2, 0]);
    });

    it("GET /library when a mark is newer than the list: still 2 reads, no write", async () => {
      const { kv, store } = await seeded();
      await (await openKvStore(kv, ALICE, 0)).saveMark("aaa", { watched: true, hidden: false });
      kv.resetCounts();
      await store.libraryResponseText();
      expect([kv.reads, kv.writes]).toEqual([2, 0]);
    });

    it("GET /library answers stored text as it is when its marks and shape match, and re-serialises it otherwise", async () => {
      const { kv } = await seeded();
      const listKey = `${await accountKey(ALICE)}:list`;
      const current = await kv.getWithMetadata<{ marksRev: number; shape: number }>(listKey, "text");
      const body = JSON.parse(current.value as string);
      // The same body with whitespace added: only text that was not parsed can come back with it.
      const spaced = JSON.stringify(body, null, 1);
      await kv.put(listKey, spaced, { metadata: current.metadata });
      expect(await (await openKvStore(kv, ALICE, 0)).libraryResponseText()).toBe(spaced);

      // The same text stored before M4 (no shape, and no awaitingClassification): parsed and written out afresh.
      const { awaitingClassification: _dropped, ...before } = body;
      const old = JSON.stringify(before);
      await kv.put(listKey, old, { metadata: { marksRev: 0 } });
      const text = await (await openKvStore(kv, ALICE, 0)).libraryResponseText();
      expect(text).not.toBe(old);
      expect(JSON.parse(text)).toEqual(body);
      expect(text).toBe(JSON.stringify(libraryResponseOf(listOf(THREE))));
    });

    it("POST /import: 4 reads (list, marks, archive, log) and 3 writes; 1 more read when it puts lengths back", async () => {
      const { kv, store } = await seeded();
      await store.loadList();
      await store.loadArchive();
      await store.loadLog();
      await store.saveArchive([]);
      await store.saveLog(emptyImportLog());
      await store.saveList(listOf(THREE));
      expect([kv.reads, kv.writes]).toEqual([4, 3]);
      await store.loadDetails(["aaa"]);
      expect(kv.reads).toBe(5);
    });

    it("POST /enrich: 3 reads (list, marks, details) and 3 writes (desc chunk, details, list)", async () => {
      const { kv, store } = await seeded();
      await store.loadList();
      await store.saveDetails(new Map([["bbb", detailsOf()]]));
      await store.saveList(listOf(THREE));
      expect([kv.reads, kv.writes]).toEqual([3, 3]);
      expect(kv.putLog.map(([key]) => key.split(":").slice(2).join(":"))).toEqual(["desc:1", "details", "list"]);
    });

    it("POST /enrich with nothing to store: no write", async () => {
      const { kv, store } = await seeded();
      await store.saveDetails(new Map());
      expect([kv.reads, kv.writes]).toEqual([0, 0]);
    });

    it("PATCH /video/:id: 2 reads (list, marks) and 2 writes (marks, then list)", async () => {
      const { kv, store } = await seeded();
      const list = (await store.loadList()) as StoredList;
      await store.saveMark("aaa", { watched: true, hidden: false });
      await store.saveList({ ...list, videos: list.videos.map((v) => (v.id === "aaa" ? { ...v, watched: true } : v)) });
      expect([kv.reads, kv.writes]).toEqual([2, 2]);
      expect(kv.putLog.map(([key]) => key.split(":")[2])).toEqual(["marks", "list"]);
    });

    it("GET /library after a PATCH answers from the stored text again (the list carries the marks' rev)", async () => {
      const { kv, store } = await seeded();
      const list = (await store.loadList()) as StoredList;
      await store.saveMark("aaa", { watched: true, hidden: false });
      await store.saveList({ ...list, videos: list.videos.map((v) => (v.id === "aaa" ? { ...v, watched: true } : v)) });
      const next = await openKvStore(kv, ALICE, 0);
      const text = await next.libraryResponseText();
      expect(JSON.parse(text).library.videos[0].watched).toBe(true);
      expect(text).toBe(JSON.stringify(libraryResponseOf((await next.loadList()) as StoredList)));
    });

    it("GET /log: 2 reads (log, details)", async () => {
      const { kv, store } = await seeded();
      await store.loadLog();
      await store.loadDetails(["aaa"]);
      expect([kv.reads, kv.writes]).toEqual([2, 0]);
    });
  });
});
