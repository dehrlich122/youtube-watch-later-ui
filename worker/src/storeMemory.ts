// An in-memory `AccountStore` for handler tests: the same behaviour as `storeKv.ts` (both pass `store.test.ts`), with
// no JSON text and no KV calls. Each `MemoryStores` holds any number of accounts, kept apart by `accountKey`.
import { emptyImportLog, type ImportLog, isClassifiedUnderCurrentList, type Video } from "shared";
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

interface AccountData {
  list: StoredList | null;
  marks: Map<string, Mark>;
  archive: Video[];
  log: ImportLog;
  details: Map<string, StoredDetails>;
  /** Cut to `cutDescription`, as the KV store keeps them. */
  descriptions: Map<string, string>;
}

/** Every account's data, by account key. */
export type MemoryStores = Map<string, AccountData>;

export function createMemoryStores(): MemoryStores {
  return new Map();
}

/** Opens the account's store in `stores`. */
export async function openMemoryStore(stores: MemoryStores, email: string): Promise<AccountStore> {
  const prefix = await accountKey(email);
  let data = stores.get(prefix);
  if (data === undefined) {
    data = { list: null, marks: new Map(), archive: [], log: emptyImportLog(), details: new Map(), descriptions: new Map() };
    stores.set(prefix, data);
  }
  const own = data;
  const marked = () => (own.list === null ? null : applyMarks(own.list, own.marks));
  // The list as last loaded by this store: `saveDetails` drops the descriptions of its videos labelled "done".
  let listRead: StoredList | null = null;

  return {
    async libraryResponseText() {
      return JSON.stringify(libraryResponseOf(marked()));
    },
    async loadList() {
      listRead = structuredClone(marked());
      return structuredClone(listRead);
    },
    async saveList(list) {
      own.list = structuredClone(list);
    },
    async loadArchive() {
      return structuredClone(own.archive);
    },
    async saveArchive(videos) {
      own.archive = structuredClone(videos);
    },
    async saveMark(id, mark) {
      own.marks.set(id, { watched: mark.watched, hidden: mark.hidden });
    },
    async loadLog() {
      return structuredClone(own.log);
    },
    async saveLog(log) {
      own.log = structuredClone(log);
    },
    async loadDetails(ids) {
      const found = new Map<string, StoredDetails>();
      for (const id of ids) {
        const stored = own.details.get(id);
        if (stored !== undefined) found.set(id, structuredClone(stored));
      }
      return found;
    },
    async loadDescriptions(ids) {
      const found = new Map<string, string>();
      for (const id of ids) {
        const stored = own.descriptions.get(id);
        if (stored !== undefined) found.set(id, stored);
      }
      return found;
    },
    async saveDetails(details) {
      if (details.size === 0) return;
      for (const video of listRead?.videos ?? []) if (video.classification === "done" && isClassifiedUnderCurrentList(video)) own.descriptions.delete(video.id);
      for (const [id, { description, ...rest }] of details) {
        own.details.set(id, structuredClone(rest));
        own.descriptions.set(id, cutDescription(description));
      }
    },
  };
}
