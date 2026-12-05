// An in-memory `AccountStore` for handler tests: the same behaviour as `storeKv.ts` (both pass `store.test.ts`), with
// no JSON text and no KV calls. Each `MemoryStores` holds any number of accounts, kept apart by `accountKey`.
import { emptyImportLog, type ImportLog, type Video, type YouTubeDetails } from "shared";
import {
  type AccountStore,
  accountKey,
  applyMarks,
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
  details: Map<string, YouTubeDetails>;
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
    data = { list: null, marks: new Map(), archive: [], log: emptyImportLog(), details: new Map() };
    stores.set(prefix, data);
  }
  const own = data;
  const marked = () => (own.list === null ? null : applyMarks(own.list, own.marks));

  return {
    async libraryResponseText() {
      return JSON.stringify(libraryResponseOf(marked()));
    },
    async loadList() {
      return structuredClone(marked());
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
        if (stored === undefined) continue;
        const { description: _description, ...rest } = structuredClone(stored);
        found.set(id, rest);
      }
      return found;
    },
    async loadDescriptions(ids) {
      const found = new Map<string, string>();
      for (const id of ids) {
        const stored = own.details.get(id);
        if (stored !== undefined) found.set(id, stored.description);
      }
      return found;
    },
    async saveDetails(details) {
      for (const [id, value] of details) own.details.set(id, structuredClone(value));
    },
  };
}
