// The KV-backed `AccountStore`: the layout, KV call counts and consistency rules are in `store.ts`.
import { emptyImportLog, type ImportLog, isClassifiedUnderCurrentList, type LibraryResponse, type Video, type YouTubeDetails } from "shared";
import {
  type AccountStore,
  accountKey,
  applyMarks,
  cutDescription,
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

/**
 * The KV metadata of `desc` (`store.ts`, "Layout"): `entries`, how many descriptions its pieces hold, counting a
 * video stored twice twice; `done`, how many videos on the list were labelled "done" when it was last compacted (or
 * fewer, when an import has since removed some), so the difference is about how many it holds that no one needs.
 */
interface DescriptionsMeta {
  entries: number;
  done: number;
}

/** One `saveDetails`'s descriptions: video id to description, cut to `DESCRIPTION_CHARS`. */
type DescriptionsPiece = Record<string, string>;

/** Compaction runs, whatever the count, once the value's text is this long and it holds anything not needed. */
const COMPACT_AT_LENGTH = 8 * 1024 * 1024;

/** The description of each of `ids` found in the `desc` text's pieces; a later piece holds a later fetch. */
function descriptionsIn(text: string, ids: Iterable<string>): Map<string, string> {
  const pieces = JSON.parse(text) as DescriptionsPiece[];
  const found = new Map<string, string>();
  for (const id of ids) {
    for (let i = pieces.length - 1; i >= 0; i--) {
      if (Object.hasOwn(pieces[i], id)) {
        found.set(id, cutDescription(pieces[i][id]));
        break;
      }
    }
  }
  return found;
}

/** The `desc` text's pieces as one map (a later piece's description replacing an earlier one's), less `drop`. */
function compacted(text: string, drop: ReadonlySet<string>): Map<string, string> {
  const merged = new Map<string, string>();
  for (const piece of JSON.parse(text) as DescriptionsPiece[]) {
    for (const [id, description] of Object.entries(piece)) if (!drop.has(id)) merged.set(id, cutDescription(description));
  }
  return merged;
}

/** Opens the account's store over `kv`. `retryAfterMs` is for tests only. */
export async function openKvStore(kv: KvBinding, email: string, retryAfterMs = RETRY_AFTER_MS): Promise<AccountStore> {
  const prefix = await accountKey(email);
  const key = (name: string) => `${prefix}:${name}`;
  // The marks as last read by this store: `saveList` stamps the list with their `rev`.
  let marksRead: MarksValue | null = null;
  // The list as last loaded by this store: `saveDetails` drops the descriptions of its videos labelled "done".
  let listRead: StoredList | null = null;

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
    const { value, metadata } = await kv.getWithMetadata<{ chunks?: number }>(key("details"), "text");
    return { details: value === null ? {} : JSON.parse(value), chunks: metadata?.chunks ?? 0 };
  }

  /**
   * The descriptions value's text and metadata. When there is none yet, the layout before M4: the `desc:<n>` chunks
   * the details' metadata counts, read and joined into the same text (one read, plus one a chunk; only until the
   * first `saveDetails` writes `desc`).
   */
  async function readDescriptionsText(): Promise<{ text: string | null; meta: DescriptionsMeta | null }> {
    const stored = await kv.getWithMetadata<DescriptionsMeta>(key("desc"), "text");
    if (stored.value !== null) return { text: stored.value, meta: stored.metadata };
    const { metadata } = await kv.getWithMetadata<{ chunks?: number }>(key("details"), "text");
    return { text: await oldChunksText(metadata?.chunks ?? 0), meta: null };
  }

  /** The `desc:0` … `desc:<chunks - 1>` chunks of the layout before M4, as one `[chunk, chunk, …]` text. */
  async function oldChunksText(chunks: number): Promise<string | null> {
    if (chunks === 0) return null;
    const texts = await Promise.all(Array.from({ length: chunks }, (_, n) => kv.get(key(`desc:${n}`), "text")));
    const found = texts.filter((text): text is string => text !== null);
    return found.length === 0 ? null : `[${found.join(",")}]`;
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
      listRead = list;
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
      const { text } = await readDescriptionsText();
      return text === null ? new Map() : descriptionsIn(text, ids);
    },

    async saveDetails(fetched: Map<string, YouTubeDetails>) {
      if (fetched.size === 0) return;
      const { details, chunks } = await readDetails();
      const stored = await kv.getWithMetadata<DescriptionsMeta>(key("desc"), "text");
      // No `desc` yet: the chunks of the layout before M4 become its first pieces. Once `desc` exists it holds them,
      // even when the details still count them (a save cut off between its two writes), so they are not read again.
      const text = stored.value ?? (await oldChunksText(chunks));
      const meta = stored.metadata ?? { entries: Object.keys(details).length, done: 0 };
      const piece: DescriptionsPiece = {};
      for (const [id, { description, ...rest }] of fetched) {
        details[id] = rest;
        piece[id] = cutDescription(description);
      }

      // The videos on the list this store loaded that are labelled "done" never need their description again.
      const done = listRead === null ? null : new Set(listRead.videos.filter((v) => v.classification === "done" && isClassifiedUnderCurrentList(v)).map((v) => v.id));
      const newlyDone = done === null ? 0 : done.size - meta.done;
      let next: { text: string; meta: DescriptionsMeta };
      if (text !== null && done !== null && newlyDone > 0 && (newlyDone * 2 >= meta.entries || text.length >= COMPACT_AT_LENGTH)) {
        // Compaction: one piece, without the descriptions no one needs.
        const kept = compacted(text, done);
        for (const [id, description] of Object.entries(piece)) kept.set(id, description);
        next = { text: `[${JSON.stringify(Object.fromEntries(kept))}]`, meta: { entries: kept.size, done: done.size } };
      } else {
        // Otherwise the new piece is added to the text as it is, without parsing it.
        const added = JSON.stringify(piece);
        next = {
          text: text === null ? `[${added}]` : `${text.slice(0, -1)},${added}]`,
          meta: { entries: meta.entries + fetched.size, done: Math.min(meta.done, done?.size ?? meta.done) },
        };
      }
      // The descriptions first, so the details never stand for a video whose description was not kept.
      await write("desc", next.text, next.meta);
      await write("details", JSON.stringify(details));
    },
  };
}
