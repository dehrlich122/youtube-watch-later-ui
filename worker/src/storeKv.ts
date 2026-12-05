// The KV-backed `AccountStore`: the layout, KV call counts and consistency rules are in `store.ts`.
import { emptyImportLog, type ImportLog, type LibraryResponse, type Video, type YouTubeDetails } from "shared";
import {
  type AccountStore,
  accountKey,
  applyMarks,
  libraryResponseOf,
  type Mark,
  type StoredDetails,
  type StoredList,
} from "./store";

/**
 * The part of the KV binding (`KVNamespace`) the store uses; the real binding satisfies it, and `kvFake.ts` gives a
 * test one. Values are always text.
 */
export interface KvBinding {
  get(key: string, type: "text"): Promise<string | null>;
  getWithMetadata<Metadata = unknown>(
    key: string,
    type: "text",
  ): Promise<{ value: string | null; metadata: Metadata | null }>;
  put(key: string, value: string, options?: { metadata?: unknown }): Promise<void>;
}

/** How long to wait before the one retry of a write KV refused for the same-key rate (1 write per second). */
const RETRY_AFTER_MS = 1100;

/**
 * The shape of the list text this code writes: 2 since M4 added `awaitingClassification`. A list stored without the
 * marker (before M4) lacks that field, so `libraryResponseText` re-serialises it instead of answering it as it is.
 */
const LIST_SHAPE = 2;

interface MarksValue {
  rev: number;
  marks: Record<string, [watched: boolean, hidden: boolean]>;
}

/** Opens the account's store over `kv`. `retryAfterMs` is for tests only. */
export async function openKvStore(kv: KvBinding, email: string, retryAfterMs = RETRY_AFTER_MS): Promise<AccountStore> {
  const prefix = await accountKey(email);
  const key = (name: string) => `${prefix}:${name}`;
  // The marks as last read by this store: `saveList` stamps the list with their `rev`.
  let marksRead: MarksValue | null = null;

  async function readJson<T>(name: string): Promise<T | null> {
    const text = await kv.get(key(name), "text");
    return text === null ? null : (JSON.parse(text) as T);
  }

  async function write(name: string, value: string, metadata?: unknown): Promise<void> {
    const options = metadata === undefined ? undefined : { metadata };
    try {
      await kv.put(key(name), value, options);
    } catch (error) {
      if (!(error instanceof Error && error.message.includes("429"))) throw error;
      await new Promise((resolve) => setTimeout(resolve, retryAfterMs));
      await kv.put(key(name), value, options);
    }
  }

  async function readMarks(): Promise<MarksValue> {
    marksRead = (await readJson<MarksValue>("marks")) ?? { rev: 0, marks: {} };
    return marksRead;
  }

  function marksMap(value: MarksValue): Map<string, Mark> {
    return new Map(Object.entries(value.marks).map(([id, [watched, hidden]]) => [id, { watched, hidden }]));
  }

  function listOf(response: LibraryResponse): StoredList | null {
    const library = response.library;
    if (library === undefined) return null;
    const list: StoredList = { videos: library.videos, updatedAt: library.updatedAt };
    if (library.lastImportedAt !== undefined) list.lastImportedAt = library.lastImportedAt;
    return list;
  }

  async function readDetails(): Promise<{ details: Record<string, StoredDetails>; chunks: number }> {
    const { value, metadata } = await kv.getWithMetadata<{ chunks: number }>(key("details"), "text");
    return { details: value === null ? {} : JSON.parse(value), chunks: metadata?.chunks ?? 0 };
  }

  return {
    async libraryResponseText() {
      const [stored, marks] = await Promise.all([
        kv.getWithMetadata<{ marksRev: number; shape?: number }>(key("list"), "text"),
        readMarks(),
      ]);
      if (stored.value === null) return JSON.stringify(libraryResponseOf(null));
      // The stored text is the answer only when its marks are current and it has today's shape (no parsing then).
      if (stored.metadata?.marksRev === marks.rev && stored.metadata.shape === LIST_SHAPE) return stored.value;
      const list = listOf(JSON.parse(stored.value) as LibraryResponse);
      return JSON.stringify(libraryResponseOf(list && applyMarks(list, marksMap(marks))));
    },

    async loadList() {
      const [response, marks] = await Promise.all([readJson<LibraryResponse>("list"), readMarks()]);
      const list = response && listOf(response);
      return list && applyMarks(list, marksMap(marks));
    },

    async saveList(list) {
      const rev = (marksRead ?? (await readMarks())).rev;
      await write("list", JSON.stringify(libraryResponseOf(list)), { marksRev: rev, shape: LIST_SHAPE });
    },

    async loadArchive() {
      return (await readJson<Video[]>("archive")) ?? [];
    },

    async saveArchive(videos) {
      await write("archive", JSON.stringify(videos));
    },

    async saveMark(id, mark) {
      // The marks this request already read (PATCH loads the list first): `store.ts` counts one read of them.
      const current = marksRead ?? (await readMarks());
      const next: MarksValue = { rev: current.rev + 1, marks: { ...current.marks, [id]: [mark.watched, mark.hidden] } };
      await write("marks", JSON.stringify(next));
      marksRead = next;
    },

    async loadLog() {
      return (await readJson<ImportLog>("log")) ?? emptyImportLog();
    },

    async saveLog(log) {
      await write("log", JSON.stringify(log));
    },

    async loadDetails(ids) {
      const { details } = await readDetails();
      const found = new Map<string, StoredDetails>();
      for (const id of ids) if (Object.hasOwn(details, id)) found.set(id, details[id]);
      return found;
    },

    async loadDescriptions(ids) {
      const { chunks } = await readDetails();
      const texts = await Promise.all(
        Array.from({ length: chunks }, (_, n) => readJson<Record<string, string>>(`desc:${n}`)),
      );
      const found = new Map<string, string>();
      for (const id of ids) {
        // A later chunk holds a later fetch of the same video.
        for (const chunk of texts) if (chunk && Object.hasOwn(chunk, id)) found.set(id, chunk[id]);
      }
      return found;
    },

    async saveDetails(fetched: Map<string, YouTubeDetails>) {
      if (fetched.size === 0) return;
      const { details, chunks } = await readDetails();
      const descriptions: Record<string, string> = {};
      for (const [id, { description, ...rest }] of fetched) {
        details[id] = rest;
        descriptions[id] = description;
      }
      // The chunk first, so the details never count a chunk that is not there.
      await write(`desc:${chunks}`, JSON.stringify(descriptions));
      await write("details", JSON.stringify(details), { chunks: chunks + 1 });
    },
  };
}
