// The list's routes (`library.ts`) against the in-memory store and against the KV store on `KvFake`, which both pass
// the same functional tests; only the KV store has call counts, asserted at the end.
import {
  type ApiError,
  type ImportLogEntry,
  type ImportRequest,
  type ImportResponse,
  LABELS_VERSION,
  type LibraryResponse,
  validateImportRequest,
  type Video,
} from "shared";
import { describe, expect, it } from "vitest";
import { payloadOf, type Row, T0, T1, T2 } from "../../shared/src/importTestBuilders";
import type { AccountContext, Deps } from "./deps";
import type { Env } from "./env";
import { KvFake } from "./kvFake";
import { scriptedLabeller } from "./labellerFake";
import { handleImport, handleLibrary, handleVideoPatch } from "./library";
import { createMemoryStores, openMemoryStore } from "./storeMemory";
import { openKvStore } from "./storeKv";
import { sampleDetails, scriptedYouTube } from "./youtubeFake";

const ALICE = "alice@example.com";
const BOB = "bob@example.com";
const [A, B, C, D] = ["a", "b", "c", "d"].map((letter) => letter.repeat(11));

/** The Worker's dependencies on one backing, with a clock a test moves between requests. */
interface Kit {
  deps: Deps;
  clock: { at: string };
  kv: KvFake | null;
}

function kitOf(openStore: Deps["openStore"], kv: KvFake | null): Kit {
  const clock = { at: T0 };
  const deps: Deps = {
    env: {} as Env,
    now: () => new Date(clock.at),
    openStore,
    youtube: scriptedYouTube({}),
    labeller: scriptedLabeller({}),
    fetcher: () => Promise.reject(new Error("no network in tests")),
  };
  return { deps, clock, kv };
}

function memoryKit(): Kit {
  const stores = createMemoryStores();
  return kitOf((email) => openMemoryStore(stores, email), null);
}

function kvKit(): Kit & { kv: KvFake } {
  const kv = new KvFake();
  return { ...kitOf((email) => openKvStore(kv, email, 0), kv), kv };
}

function ctxOf(kit: Kit, body: unknown, email = ALICE, id?: string): AccountContext {
  return {
    request: new Request("http://worker.example.com/x"),
    deps: kit.deps,
    body,
    email,
    params: id === undefined ? {} : { id },
  };
}

function importBody(rows: Row[], over: Partial<ImportRequest> = {}): ImportRequest {
  return { payload: payloadOf(rows), via: "tab", ...over };
}

/** Imports `rows` as `email` at `at`; the response, parsed. */
async function importRows(kit: Kit, rows: Row[], at: string, email = ALICE): Promise<ImportResponse> {
  kit.clock.at = at;
  const response = await handleImport(ctxOf(kit, importBody(rows), email));
  expect(response.status).toBe(200);
  return (await response.json()) as ImportResponse;
}

async function patch(kit: Kit, id: string, body: unknown, email = ALICE): Promise<Response> {
  return handleVideoPatch(ctxOf(kit, body, email, id));
}

async function libraryOf(kit: Kit, email = ALICE): Promise<LibraryResponse> {
  return (await handleLibrary(ctxOf(kit, undefined, email))).json() as Promise<LibraryResponse>;
}

async function logOf(kit: Kit, email = ALICE): Promise<ImportLogEntry[]> {
  return (await (await kit.deps.openStore(email)).loadLog()).entries;
}

/** Plays what a pass of `POST /enrich` leaves: `enrichment` "found" (and a length) on the video, and its details. */
async function settle(kit: Kit, id: string, details: Parameters<typeof sampleDetails>[0], over: Partial<Video> = {}) {
  const store = await kit.deps.openStore(ALICE);
  const list = await store.loadList();
  if (list === null) throw new Error("nothing imported");
  const videos = list.videos.map((video) => (video.id === id ? { ...video, enrichment: "found" as const, ...over } : video));
  await store.saveList({ ...list, videos });
  await store.saveDetails(new Map([[id, sampleDetails(details)]]));
}

describe.each([
  ["the in-memory store", memoryKit],
  ["the KV store", kvKit],
])("the list's routes on %s", (_name, makeKit) => {
  it("answers an account that has never imported with an empty library", async () => {
    const response = await handleLibrary(ctxOf(makeKit(), undefined));
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("application/json");
    expect(await response.text()).toBe('{"awaitingEnrichment":0,"awaitingClassification":0}');
  });

  describe("POST /import", () => {
    it("takes a first import: the whole list, a full log entry, nothing waiting fetched", async () => {
      const kit = makeKit();
      const body = await importRows(kit, [{ id: A }, { id: B, lengthSeconds: 90 }, { id: C, unavailable: true }], T0);
      expect(body.first).toBe(true);
      expect(body.summary).toEqual({ found: 3, added: 3, removed: 0, updated: 0, unavailable: 1 });
      expect(body.awaitingEnrichment).toBe(3);
      expect(body.library.videos.map((video) => video.id)).toEqual([A, B, C]);
      expect(body.library.updatedAt).toBe(T0);
      expect(body.library.lastImportedAt).toBe(T0);
      expect(body.library.videos[0]).toMatchObject({ firstSeenAt: T0, watched: false, hidden: false });
      expect(Object.keys(body.library)).not.toContain("archive");
      expect(Object.keys(body)).not.toContain("archive");

      expect(await libraryOf(kit)).toEqual({ library: body.library, awaitingEnrichment: 3, awaitingClassification: 0 });
      const entries = await logOf(kit);
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({ kind: "full", importedAt: T0, via: "tab", summary: body.summary });
      expect(await (await kit.deps.openStore(ALICE)).loadArchive()).toEqual([]);
    });

    it("takes a second import: what was added and removed, the archive and a changes entry", async () => {
      const kit = makeKit();
      await importRows(kit, [{ id: A }, { id: B }, { id: C }], T0);
      const body = await importRows(kit, [{ id: A, title: "A new title" }, { id: C }, { id: D }], T1);
      expect(body.first).toBe(false);
      expect(body.summary).toEqual({ found: 3, added: 1, removed: 1, updated: 1, unavailable: 0 });
      expect(body.library.videos.map((video) => video.id)).toEqual([A, C, D]);
      expect(body.library.videos[2]).toMatchObject({ firstSeenAt: T1 });
      expect(body.library.lastImportedAt).toBe(T1);

      expect((await (await kit.deps.openStore(ALICE)).loadArchive()).map((video) => video.id)).toEqual([B]);
      const entries = await logOf(kit);
      expect(entries).toHaveLength(2);
      const last = entries[1];
      expect(last).toMatchObject({ kind: "changes", importedAt: T1, removed: [B] });
      if (last.kind === "changes") expect(last.added.map((video) => video.id)).toEqual([D]);
    });

    it("refuses a body the validator refuses, with its reasons, and stores nothing", async () => {
      const kit = makeKit();
      const bad = importBody([{ id: A }], { via: "carrier" as never });
      const expected = validateImportRequest(bad);
      expect(expected.ok).toBe(false);
      for (const body of [bad, "not an object", undefined]) {
        const response = await handleImport(ctxOf(kit, body));
        expect(response.status).toBe(400);
        const error = (await response.json()) as ApiError;
        expect(error.code).toBe("invalid-request");
        expect(error.reasons?.length).toBeGreaterThan(0);
        if (body === bad && !expected.ok) expect(error.reasons).toEqual(expected.reasons);
      }
      expect(await libraryOf(kit)).toEqual({ awaitingEnrichment: 0, awaitingClassification: 0 });
      expect(await logOf(kit)).toEqual([]);
    });

    it("keeps a video's watched and hidden marks through an import", async () => {
      const kit = makeKit();
      await importRows(kit, [{ id: A }, { id: B }], T0);
      await patch(kit, A, { watched: true });
      await patch(kit, B, { hidden: true });
      const body = await importRows(kit, [{ id: A }, { id: B }, { id: C }], T1);
      expect(body.library.videos.map((video) => [video.watched, video.hidden])).toEqual([
        [true, false],
        [false, true],
        [false, false],
      ]);
      expect((await libraryOf(kit)).library?.videos.map((video) => [video.watched, video.hidden])).toEqual([
        [true, false],
        [false, true],
        [false, false],
      ]);
    });

    it("brings a video back from the archive with its firstSeenAt and enrichment", async () => {
      const kit = makeKit();
      await importRows(kit, [{ id: A }, { id: B }], T0);
      await settle(kit, B, {}, { genre: "Tech & Apps", summary: "An invented summary." });
      await importRows(kit, [{ id: A }], T1);
      const body = await importRows(kit, [{ id: A }, { id: B }], T2);
      expect(body.summary.added).toBe(1);
      expect(body.library.videos[1]).toMatchObject({
        id: B,
        firstSeenAt: T0,
        enrichment: "found",
        genre: "Tech & Apps",
        summary: "An invented summary.",
      });
      expect(await (await kit.deps.openStore(ALICE)).loadArchive()).toEqual([]);
      expect(body.awaitingEnrichment).toBe(1);
    });

    it("counts the videos already waiting for labels, in the import and in GET /library", async () => {
      const kit = makeKit();
      await importRows(kit, [{ id: A }, { id: B }, { id: C }], T0);
      await settle(kit, A, {});
      await settle(kit, B, {}, { classification: "done", labelsVersion: LABELS_VERSION });
      const body = await importRows(kit, [{ id: A }, { id: B }, { id: C }, { id: D }], T1);
      expect(body.awaitingEnrichment).toBe(2);
      expect(body.awaitingClassification).toBe(1);
      expect((await libraryOf(kit)).awaitingClassification).toBe(1);
    });

    it("counts a video labelled under an older list as waiting for labels, in the import and in GET /library", async () => {
      const kit = makeKit();
      await importRows(kit, [{ id: A }, { id: B }, { id: C }], T0);
      await settle(kit, A, {}, { classification: "done" }); // no labelsVersion: labelled under the first list
      await settle(kit, B, {}, { classification: "done", labelsVersion: LABELS_VERSION });
      await settle(kit, C, {}, { classification: "failed" });
      const body = await importRows(kit, [{ id: A }, { id: B }, { id: C }], T1);
      expect(body.awaitingClassification).toBe(2);
      expect((await libraryOf(kit)).awaitingClassification).toBe(2);
    });

    describe("a length YouTube gave and the page's row lacks", () => {
      it("is put back, and is neither counted nor logged as the import's change", async () => {
        const kit = makeKit();
        await importRows(kit, [{ id: A }, { id: B }], T0);
        await settle(kit, A, { lengthSeconds: 900 }, { lengthSeconds: 900 });
        const body = await importRows(kit, [{ id: A }, { id: B }], T1);
        expect(body.library.videos[0].lengthSeconds).toBe(900);
        expect(body.summary.updated).toBe(0);
        expect((await libraryOf(kit)).library?.videos[0].lengthSeconds).toBe(900);
        const last = (await logOf(kit))[1];
        expect(last).toMatchObject({ kind: "changes", changed: [], summary: { updated: 0 } });
      });

      it("leaves the video's other changes counted and logged", async () => {
        const kit = makeKit();
        await importRows(kit, [{ id: A }], T0);
        await settle(kit, A, { lengthSeconds: 900 }, { lengthSeconds: 900 });
        const body = await importRows(kit, [{ id: A, title: "Renamed" }], T1);
        expect(body.library.videos[0]).toMatchObject({ title: "Renamed", lengthSeconds: 900 });
        expect(body.summary.updated).toBe(1);
        expect((await logOf(kit))[1]).toMatchObject({ changed: [{ id: A, set: { title: "Renamed" }, cleared: [] }] });
      });

      it("still counts and logs a page length that went away when YouTube's differs from it", async () => {
        const kit = makeKit();
        await importRows(kit, [{ id: A, lengthSeconds: 600 }], T0);
        await settle(kit, A, { lengthSeconds: 900 });
        const body = await importRows(kit, [{ id: A }], T1);
        expect(body.library.videos[0].lengthSeconds).toBe(900);
        expect(body.summary.updated).toBe(1);
        expect((await logOf(kit))[1]).toMatchObject({ changed: [{ id: A, set: {}, cleared: ["lengthSeconds"] }] });
      });

      it("stays absent for a video YouTube gave no length, or never found", async () => {
        const kit = makeKit();
        await importRows(kit, [{ id: A }, { id: B }], T0);
        await settle(kit, A, { lengthSeconds: undefined });
        const body = await importRows(kit, [{ id: A }, { id: B }], T1);
        expect(body.library.videos.map((video) => video.lengthSeconds)).toEqual([undefined, undefined]);
        expect(body.summary.updated).toBe(0);
      });
    });
  });

  describe("PATCH /video/:id", () => {
    async function imported(): Promise<Kit> {
      const kit = makeKit();
      await importRows(kit, [{ id: A }, { id: B }], T0);
      return kit;
    }

    it("marks a video watched, answers it as stored and leaves the other video and fields alone", async () => {
      const kit = await imported();
      const response = await patch(kit, A, { watched: true });
      expect(response.status).toBe(200);
      const video = (await response.json()) as Video;
      expect(video).toMatchObject({ id: A, watched: true, hidden: false, firstSeenAt: T0 });
      const list = (await libraryOf(kit)).library;
      expect(list?.videos.map((v) => [v.watched, v.hidden])).toEqual([
        [true, false],
        [false, false],
      ]);
      expect(list?.updatedAt).toBe(T0);
    });

    it("marks a video hidden, and a patch with one field leaves the other as it is", async () => {
      const kit = await imported();
      await patch(kit, A, { watched: true });
      const hidden = (await (await patch(kit, A, { hidden: true })).json()) as Video;
      expect(hidden).toMatchObject({ watched: true, hidden: true });
      const unwatched = (await (await patch(kit, A, { watched: false })).json()) as Video;
      expect(unwatched).toMatchObject({ watched: false, hidden: true });
    });

    it("sets both fields at once, and undoes them", async () => {
      const kit = await imported();
      expect(await (await patch(kit, B, { watched: true, hidden: true })).json()).toMatchObject({ watched: true, hidden: true });
      expect(await (await patch(kit, B, { watched: false, hidden: false })).json()).toMatchObject({
        watched: false,
        hidden: false,
      });
      expect((await libraryOf(kit)).library?.videos[1]).toMatchObject({ watched: false, hidden: false });
    });

    it("answers not-found for an id that was never imported, and for one only in the archive", async () => {
      const kit = await imported();
      await importRows(kit, [{ id: A }], T1);
      for (const id of [C, B]) {
        const response = await patch(kit, id, { watched: true });
        expect(response.status).toBe(404);
        expect(((await response.json()) as ApiError).code).toBe("not-found");
      }
      expect((await libraryOf(kit)).library?.videos.map((video) => video.watched)).toEqual([false]);
    });

    it("answers not-found for an account that has never imported", async () => {
      expect((await patch(makeKit(), A, { watched: true })).status).toBe(404);
    });

    it("refuses a body the validator refuses, with its reasons", async () => {
      const kit = await imported();
      for (const body of [{}, { watched: "yes" }, [], null]) {
        const response = await patch(kit, A, body);
        expect(response.status).toBe(400);
        const error = (await response.json()) as ApiError;
        expect(error.code).toBe("invalid-request");
        expect(error.reasons?.length).toBeGreaterThan(0);
      }
    });
  });

  it("keeps two accounts' lists, marks and logs apart through every route", async () => {
    const kit = makeKit();
    await importRows(kit, [{ id: A }, { id: B }], T0, ALICE);
    await patch(kit, A, { watched: true }, ALICE);

    expect(await libraryOf(kit, BOB)).toEqual({ awaitingEnrichment: 0, awaitingClassification: 0 });
    expect((await patch(kit, A, { hidden: true }, BOB)).status).toBe(404);
    expect(await logOf(kit, BOB)).toEqual([]);

    const bob = await importRows(kit, [{ id: A }, { id: C }], T1, BOB);
    expect(bob.first).toBe(true);
    expect(bob.library.videos.map((video) => [video.id, video.watched])).toEqual([
      [A, false],
      [C, false],
    ]);
    expect(await (await kit.deps.openStore(BOB)).loadArchive()).toEqual([]);

    const alice = (await libraryOf(kit, ALICE)).library;
    expect(alice?.videos.map((video) => [video.id, video.watched])).toEqual([
      [A, true],
      [B, false],
    ]);
    expect(alice?.lastImportedAt).toBe(T0);
    expect(await logOf(kit, ALICE)).toHaveLength(1);
    expect(await logOf(kit, BOB)).toHaveLength(1);
  });
});

describe("the KV calls each route makes (store.ts, 'KV calls per route')", () => {
  const counts = (kit: { kv: KvFake }) => [kit.kv.reads, kit.kv.writes];

  /** The key's name after the account prefix: "list", "marks", "log", "archive". */
  const written = (kit: { kv: KvFake }) => kit.kv.putLog.map(([key, outcome]) => `${key.split(":").pop()} ${outcome}`);

  it("GET /library: 2 reads, no write", async () => {
    const kit = kvKit();
    await handleLibrary(ctxOf(kit, undefined));
    expect(counts(kit)).toEqual([2, 0]);
    await importRows(kit, [{ id: A }], T0);
    kit.kv.resetCounts();
    await handleLibrary(ctxOf(kit, undefined));
    expect(counts(kit)).toEqual([2, 0]);
  });

  it("POST /import: 4 reads (list, marks, archive, log) and 3 writes (archive, log, list)", async () => {
    const kit = kvKit();
    await importRows(kit, [{ id: A }, { id: B }], T0);
    expect(counts(kit)).toEqual([4, 3]);
    expect(written(kit)).toEqual(["archive accepted", "log accepted", "list accepted"]);
    kit.kv.resetCounts();
    await importRows(kit, [{ id: A }, { id: C }], T1);
    expect(counts(kit)).toEqual([4, 3]);
  });

  it("POST /import: a fifth read (the details) only when a found video has no length to be put back", async () => {
    const kit = kvKit();
    await importRows(kit, [{ id: A }, { id: B, lengthSeconds: 60 }], T0);
    await settle(kit, A, { lengthSeconds: 900 }, { lengthSeconds: 900 });
    await settle(kit, B, { lengthSeconds: 60 });

    // B has a length in its row, A has none: A's length is read back.
    kit.kv.resetCounts();
    await importRows(kit, [{ id: A }, { id: B, lengthSeconds: 60 }], T1);
    expect(counts(kit)).toEqual([5, 3]);

    // Every row has a length: nothing to put back, so no read of the details.
    kit.kv.resetCounts();
    await importRows(kit, [{ id: A, lengthSeconds: 900 }, { id: B, lengthSeconds: 60 }], T2);
    expect(counts(kit)).toEqual([4, 3]);
  });

  it("POST /import: a refused body touches no storage", async () => {
    const kit = kvKit();
    await handleImport(ctxOf(kit, { payload: {}, via: "tab" }));
    expect(counts(kit)).toEqual([0, 0]);
  });

  it("PATCH /video/:id: 2 reads (list, marks) and 2 writes, the marks before the list", async () => {
    const kit = kvKit();
    await importRows(kit, [{ id: A }], T0);
    kit.kv.resetCounts();
    await patch(kit, A, { watched: true });
    expect(counts(kit)).toEqual([2, 2]);
    expect(written(kit)).toEqual(["marks accepted", "list accepted"]);
  });

  it("PATCH /video/:id: the stored list carries the new marks, so a read that trusts its stamp sees them", async () => {
    const kit = kvKit();
    await importRows(kit, [{ id: A }, { id: B }], T0);
    await patch(kit, A, { watched: true });
    await patch(kit, B, { hidden: true });
    kit.kv.resetCounts();
    const response = await handleLibrary(ctxOf(kit, undefined));
    const body = (await response.json()) as LibraryResponse;
    expect(body.library?.videos.map((video) => [video.watched, video.hidden])).toEqual([
      [true, false],
      [false, true],
    ]);
    expect(counts(kit)).toEqual([2, 0]);
  });

  it("PATCH /video/:id: an unknown id reads twice and writes nothing; a refused body touches nothing", async () => {
    const kit = kvKit();
    await importRows(kit, [{ id: A }], T0);
    kit.kv.resetCounts();
    await patch(kit, C, { watched: true });
    expect(counts(kit)).toEqual([2, 0]);
    kit.kv.resetCounts();
    await patch(kit, A, {});
    expect(counts(kit)).toEqual([0, 0]);
  });
});
