// `GET /log` (`log.ts`): the stored log with what YouTube knows filled in on read, never written back.
import { emptyImportLog, type ImportLog, type LogResponse } from "shared";
import { describe, expect, it } from "vitest";
import { payloadOf, type Row, T0, T1 } from "../../shared/src/importTestBuilders";
import type { AccountContext, Deps } from "./deps";
import type { Env } from "./env";
import { KvFake } from "./kvFake";
import { scriptedLabeller } from "./labellerFake";
import { handleImport } from "./library";
import { handleLog } from "./log";
import { openKvStore } from "./storeKv";
import { sampleDetails, scriptedYouTube } from "./youtubeFake";

const ALICE = "alice@example.com";
const BOB = "bob@example.com";
const [A, B, C] = ["a", "b", "c"].map((letter) => letter.repeat(11));

/** Dependencies over the KV store on a fake, so a test can count what the route reads and writes. */
function kitOf(): { deps: Deps; kv: KvFake; clock: { at: string } } {
  const kv = new KvFake();
  const clock = { at: T0 };
  const deps: Deps = {
    env: {} as Env,
    now: () => new Date(clock.at),
    openStore: (email) => openKvStore(kv, email, 0),
    youtube: scriptedYouTube({}),
    labeller: scriptedLabeller({}),
    fetcher: () => Promise.reject(new Error("no network in tests")),
  };
  return { deps, kv, clock };
}
type Kit = ReturnType<typeof kitOf>;

function ctxOf(kit: Kit, body: unknown, email = ALICE): AccountContext {
  return { request: new Request("http://worker.example.com/x"), deps: kit.deps, body, email, params: {} };
}

async function importRows(kit: Kit, rows: Row[], at: string, email = ALICE): Promise<void> {
  kit.clock.at = at;
  const response = await handleImport(ctxOf(kit, { payload: payloadOf(rows), via: "paste" }, email));
  expect(response.status).toBe(200);
}

async function logOf(kit: Kit, email = ALICE): Promise<LogResponse> {
  const response = await handleLog(ctxOf(kit, undefined, email));
  expect(response.status).toBe(200);
  return (await response.json()) as LogResponse;
}

async function storedLog(kit: Kit, email = ALICE): Promise<ImportLog> {
  return (await kit.deps.openStore(email)).loadLog();
}

async function storeDetails(kit: Kit, id: string, over: Parameters<typeof sampleDetails>[0] = {}, email = ALICE) {
  await (await kit.deps.openStore(email)).saveDetails(new Map([[id, sampleDetails(over)]]));
}

describe("GET /log", () => {
  it("gives an account that has never imported the empty log, after 2 reads and no write", async () => {
    const kit = kitOf();
    expect(await logOf(kit)).toEqual(emptyImportLog());
    expect([kit.kv.reads, kit.kv.writes]).toEqual([2, 0]);
  });

  it("gives the log as stored when no details are known", async () => {
    const kit = kitOf();
    await importRows(kit, [{ id: A }, { id: B, lengthSeconds: 90 }], T0);
    await importRows(kit, [{ id: A }, { id: B, lengthSeconds: 90 }, { id: C }], T1);
    expect(await logOf(kit)).toEqual(await storedLog(kit));
  });

  it("fills a full entry's videos and a changes entry's added videos from the stored details", async () => {
    const kit = kitOf();
    await importRows(kit, [{ id: A }, { id: B }], T0);
    await importRows(kit, [{ id: A }, { id: B }, { id: C }], T1);
    await storeDetails(kit, A, { uploadedAt: "2020-01-02T03:04:05.000Z", viewCount: 77, categoryId: "10", language: "fr" });
    await storeDetails(kit, C, { tags: ["x"], topicCategories: undefined, viewCount: undefined });

    const log = await logOf(kit);
    const [first, second] = log.entries;
    if (first.kind !== "full" || second.kind !== "changes") throw new Error("unexpected entry kinds");
    expect(first.videos[0]).toMatchObject({
      id: A,
      uploadedAt: "2020-01-02T03:04:05.000Z",
      categoryId: "10",
      tags: ["sample", "invented"],
      topicCategories: ["https://en.wikipedia.org/wiki/Knowledge"],
      language: "fr",
      viewCount: 77,
    });
    // B has no stored details: left as the page gave it.
    expect(Object.keys(first.videos[1]).sort()).toEqual(["id", "position", "title", "unavailable"]);
    // C was added by the second import; fields YouTube lacks are not written as undefined.
    expect(second.added[0]).toMatchObject({ id: C, tags: ["x"], categoryId: "27", language: "en" });
    expect(Object.keys(second.added[0])).not.toContain("viewCount");
    expect(Object.keys(second.added[0])).not.toContain("topicCategories");
    // The page's length is the log's: the details' length is not copied (it is not in LOGGED_DETAIL_FIELDS), and the
    // description never reaches the log.
    expect(Object.keys(first.videos[0])).not.toContain("description");
    expect(first.videos[0]).not.toHaveProperty("lengthSeconds");
  });

  it("never rewrites the stored log, and reads the log and the details once each", async () => {
    const kit = kitOf();
    await importRows(kit, [{ id: A }], T0);
    await storeDetails(kit, A);
    const before = await storedLog(kit);
    kit.kv.resetCounts();
    await logOf(kit);
    expect([kit.kv.reads, kit.kv.writes]).toEqual([2, 0]);
    expect(await storedLog(kit)).toEqual(before);
    const first = before.entries[0];
    expect(first.kind === "full" && first.videos[0]).not.toHaveProperty("uploadedAt");
  });

  it("fills only from the account's own details, and shows only its own log", async () => {
    const kit = kitOf();
    await importRows(kit, [{ id: A }], T0, ALICE);
    await importRows(kit, [{ id: A }, { id: B }], T1, BOB);
    await storeDetails(kit, A, { viewCount: 11 }, ALICE);

    const alice = await logOf(kit, ALICE);
    expect(alice.entries).toHaveLength(1);
    expect(alice.entries[0]).toMatchObject({ importedAt: T0 });
    const bob = await logOf(kit, BOB);
    expect(bob.entries).toHaveLength(1);
    const bobEntry = bob.entries[0];
    expect(bobEntry).toMatchObject({ importedAt: T1 });
    if (bobEntry.kind === "full") {
      expect(bobEntry.videos.map((video) => video.id)).toEqual([A, B]);
      expect(bobEntry.videos[0]).not.toHaveProperty("viewCount");
    }
  });
});
