// What the Worker stores for each account, and how (M3-0b fixed the layout; M3-2 builds on it).
//
// Limits this layout was chosen against, read on 2026-12-05:
// - developers.cloudflare.com/workers/platform/limits: Workers Free plan, "CPU time per HTTP request" 10 ms (with
//   "some built-in flexibility" for a Worker that "infrequently runs over"; waiting on KV or fetch does not count);
//   "Subrequests" 50 per request, and a subrequest is "any request a Worker makes using the Fetch API or to
//   Cloudflare services like R2, KV, or D1", so every KV call below counts; at most six connections open at once.
// - developers.cloudflare.com/kv/platform/limits and /kv/platform/pricing: Free plan, 100,000 reads, 1,000 writes,
//   1,000 deletes and 1,000 lists per day; 1 write per second to the same key; values up to 25 MiB; keys up to 512
//   bytes; metadata up to 1024 bytes; 1 GB stored.
// - developers.cloudflare.com/kv/concepts/how-kv-works: reads are eventually consistent; a change is "usually"
//   visible at once where it was made but "this is not guaranteed", and may take 60 seconds or more elsewhere. No
//   transactions, no compare-and-set.
//
// Measured (worker/src/storageCost.test.ts, 5,000 videos with every enrichment field, Node on an Intel i5-13600KF,
// median of 9): the list is 1.7 MB of JSON; parse 1.9 ms, stringify 2.1 ms; parsing and validating an import body
// 2.1 ms; `mergeImport` 3.4 ms. The YouTube details are 6.2 MB with descriptions (4.3 ms to parse). So an import of
// 5,000 videos costs about 10 ms of CPU here, at the free plan's limit before Cloudflare's slower cores; a split list
// would not help, because an import reads and writes every video anyway, and would add KV calls. Every other route
// stays near or under 4 ms by keeping the list one value, read without parsing where possible, and the details out
// of it.
//
// Measured for the labelling pass (the second test in the same file; Node on a desktop, not the Worker; median of 9,
// 5,000 videos waiting, `desc` built by 10 `saveDetails` calls of 500 descriptions of 500 characters): `desc` is 2.5 MB
// and parses in about 1.4 to 2.4 ms with 100 ids picked; the details without descriptions are 1.25 MB and parse in
// 3 to 5 ms; the list parses in about 2 ms and stringifies in about 2.5 ms (timings vary by a third from run to run).
// A pass parses the list twice, the details, `desc`, and stringifies the list once: 11 to 18 ms on paper. Open risk:
// by these figures a labelling pass at 5,000 videos is over 10 ms of parsing, the free plan's CPU limit, so it is
// still to be measured on the deployed Worker; the model's waiting time does not count, the parsing does. On
// 2026-12-05 a full labelling run of 1,743 videos completed on the deployed Worker without the CPU limit error;
// 5,000 is still unmeasured.
//
// Layout. Every key starts with the account key: "a:" plus the lower-case hex SHA-256 of the email trimmed and
// lower-cased (`accountKey`), so an email never appears in a key name, and one account's keys can never be built
// from another's email. Values are JSON text.
// - `<account>:list`: the `LibraryResponse` body exactly as `GET /library` sends it (videos with marks applied,
//   `updatedAt`, `lastImportedAt`, `awaitingEnrichment`, `awaitingClassification`; never the archive). KV metadata
//   `{ marksRev, shape }`: the `rev` of the marks value it was written with, and the version of the text's shape
//   (2 since M4 added `awaitingClassification`; a list stored before has no `shape`).
// - `<account>:marks`: `{ rev, marks: { [videoId]: [watched, hidden] } }`, every video ever marked (archived ones too).
//   The source of truth for watched and hidden: applied over the list on every read.
// - `<account>:archive`: `Video[]`, the library's archive; read and written only by `POST /import`.
// - `<account>:log`: the `ImportLog`; read by `GET /log`, read and written by `POST /import`.
// - `<account>:details`: `{ [videoId]: StoredDetails }`, YouTube's details without the description. Its KV
//   metadata `{ chunks }` is only on a value written before M4 (see the old chunks below); a save now writes none.
// - `<account>:desc`: a JSON array of pieces, one per `saveDetails` call, each `{ [videoId]: the first
//   `DESCRIPTION_CHARS` characters of the description }`; a later piece wins. Kept apart from the details because
//   descriptions are most of the details' size and only the labelling pass reads them. KV metadata `{ entries, done }`:
//   how many descriptions the pieces hold (a video stored twice counts twice), and how many videos on the list were
//   labelled "done" at the last compaction. `saveDetails` adds its piece by splicing text onto the stored value, with
//   no parse. It compacts the value to one piece, in that same write, only when this store loaded the list in this
//   request and the videos labelled "done" since the last compaction are at least half of `entries`, or the text
//   has reached 8 MiB. Compaction drops only the descriptions of videos labelled "done" under the current
//   `LABELS_VERSION` (one labelled under an older list waits again and keeps its own): "failed" ones stay in case they
//   get a second try, and videos off the list stay because they may come back from the archive.
// - Old chunks (written before M4): `<account>:desc:<n>`, n = 0, 1, 2…, with the details' `{ chunks }` metadata
//   counting them. While `desc` is absent the reader joins them (one read, plus one a chunk) and cuts each
//   description on read; the next `saveDetails` folds them into `desc` by text. After that they are never read.
//   They stay in KV, because the binding has no delete.
//
// KV calls per route (reads + writes; each counts against the 50 subrequests and the daily limits):
// - `GET /health`, `POST /auth`: none.
// - `GET /library`: 2 reads (list, marks), no write. Answers the stored text without parsing it when its
//   `marksRev` matches the marks' `rev` and its `shape` is the current one; otherwise (new marks, or a list stored
//   before M4) parses, applies the marks and serialises (about 4 ms at 5,000).
// - `POST /import`: 4 reads (list, marks, archive, log), plus 1 (details) when the merged list has a video without a
//   length that YouTube found, to put YouTube's length back; 3 writes (archive, log, list).
// - `POST /enrich`: 4 reads (list, marks, details, desc), 3 writes (desc, details, list); none when nothing waits.
// - `POST /classify`: 6 reads (list, marks, details, desc, then list and marks again after the model answers), 1
//   write (list), plus 1 or 2 calls to the model.
// - Reading descriptions (`loadDescriptions`): 1 read (more only for the old chunks, until the first save).
// - `PATCH /video/:id`: 2 reads (list, marks), 2 writes (marks, then list).
// - `GET /log`: 2 reads (log, details).
// The daily 1,000 writes allow, e.g., a 5,000-video first run of 83 writes (import 3, ten enrichment passes 30, fifty
// labelling passes of 100 videos 50) and still about 450 marks a day (two writes each).
//
// Size of `desc` at 5,000 waiting videos: about 2.5 MB for typical text, about 7.5 MB when every character is CJK
// (3 bytes each), and at most about 14.4 MiB if every character were escaped to 6 bytes, under KV's 25 MiB. A value
// past 8 MiB is trimmed at the next save when anything on it is "done".
//
// Two devices at once. KV keeps the last write to a key and has no transactions, and a read may be stale. What that
// means here, and what the Worker does about it:
// - A mark against an import or an enrichment pass (the phone marks a video while the computer enriches): safe. The
//   mark is written to `marks`, which only `PATCH` writes, before the list; a pass that read the list earlier and
//   writes it later carries an older `marksRev`, so every read applies the newer marks again. No mark is lost.
// - Two marks at the same moment (two devices, or two requests in flight from one): each reads `marks`, adds its
//   own and writes; the later write drops the other's mark. The app sends one `PATCH` at a time, which removes the
//   one-device case as long as KV shows a write at once where it was made ("usually", not guaranteed). Two devices
//   marking within about a second of each other can still lose one mark; it is listed for the owner.
// - An import against an enrichment pass: the later list write wins; videos the pass settled may go back to waiting
//   and are fetched again by the next pass (their details are kept). Nothing the user did is lost.
// - Two enrichment passes saving at once: the later `desc` write drops the other's piece. When both took the same
//   batch (the usual case) nothing is lost. When an import between them changed the batch, some "found" videos can
//   end with no description and are labelled without one (the pass sends an empty description).
// - The labelling pass never writes `desc`, so it cannot race an append. It reads the list again after the model
//   answers (about 15 seconds later) and applies the labels by id to the videos still waiting, because writing back
//   the list it first read would overwrite an import made in between.
// - Two writes to one key within a second are refused by KV ("429"); the KV store waits a second and tries once more.
import { type ImportLog, isAwaitingClassification, type Library, type LibraryResponse, type Video, type YouTubeDetails } from "shared";
import { DESCRIPTION_CHARS } from "./labeller";

/** A library as stored without its archive: what every route but `POST /import` reads and writes. */
export interface StoredList {
  /** As in `Library`; `watched` and `hidden` as the marks give them. */
  videos: Video[];
  updatedAt: string;
  lastImportedAt?: string;
}

/** YouTube's details for one video as stored for every read: all but the description (`loadDescriptions`). */
export type StoredDetails = Omit<YouTubeDetails, "description">;

/** A video's marks as stored: both values, as they now stand. */
export interface Mark {
  watched: boolean;
  hidden: boolean;
}

/**
 * One account's storage. Open one per request with the account's email (`openKvStore`, or `openMemoryStore` in
 * tests); it reads and writes only that account's keys. Values passed in and returned are never shared with the
 * store's own copy: changing a returned object changes nothing stored.
 */
export interface AccountStore {
  /**
   * The `GET /library` body, as JSON text: the stored list with the current marks applied and its
   * `awaitingEnrichment` and `awaitingClassification`, or `{"awaitingEnrichment":0,"awaitingClassification":0}` when
   * the account has never imported.
   */
  libraryResponseText(): Promise<string>;
  /** The list with the current marks applied to its videos, or null when the account has never imported. */
  loadList(): Promise<StoredList | null>;
  /**
   * Stores `list` as the account's list and works out its `awaitingEnrichment` (videos without `enrichment`) and
   * `awaitingClassification` (`isAwaitingClassification`). The
   * videos' `watched` and `hidden` are stored as given; reads apply the marks over them anyway.
   */
  saveList(list: StoredList): Promise<void>;
  /** The archive (`Library.archive`); empty when there is none. */
  loadArchive(): Promise<Video[]>;
  saveArchive(videos: Video[]): Promise<void>;
  /**
   * Records `mark` as video `id`'s watched and hidden, replacing what was recorded. Does not check that the video is
   * on the list (the handler does) and does not change the stored list: `PATCH` saves the list after this.
   */
  saveMark(id: string, mark: Mark): Promise<void>;
  /** The import log, `emptyImportLog()` when there is none. */
  loadLog(): Promise<ImportLog>;
  saveLog(log: ImportLog): Promise<void>;
  /** The stored details of those of `ids` that have any, without descriptions. Ids with none are left out. */
  loadDetails(ids: Iterable<string>): Promise<Map<string, StoredDetails>>;
  /**
   * The descriptions of those of `ids` that have one kept, each cut to `cutDescription` (M4's labelling pass). A
   * video whose details were saved keeps its description at least until it is labelled "done" under the current
   * `LABELS_VERSION`; ids with none are left out.
   */
  loadDescriptions(ids: Iterable<string>): Promise<Map<string, string>>;
  /**
   * Stores (adds or replaces) the details of each video in `details`, and its description cut to `cutDescription`;
   * other videos' details are kept. When this store has loaded the list (`loadList`), the descriptions of the videos
   * on it labelled "done" under the current `LABELS_VERSION` may be dropped (the KV store does it when that pays, the
   * memory store every time).
   */
  saveDetails(details: Map<string, YouTubeDetails>): Promise<void>;
}

/** A description as stored and read back: its first `DESCRIPTION_CHARS` characters, all the labeller is given. */
export function cutDescription(description: string): string {
  return description.length > DESCRIPTION_CHARS ? description.slice(0, DESCRIPTION_CHARS) : description;
}

/** The `GET /library` body for a stored list: what `libraryResponseText` serialises. */
export function libraryResponseOf(list: StoredList | null): LibraryResponse {
  if (list === null) return { awaitingEnrichment: 0, awaitingClassification: 0 };
  const library: Library = { videos: list.videos, updatedAt: list.updatedAt };
  if (list.lastImportedAt !== undefined) library.lastImportedAt = list.lastImportedAt;
  return {
    library,
    awaitingEnrichment: list.videos.filter((video) => video.enrichment === undefined).length,
    awaitingClassification: list.videos.filter(isAwaitingClassification).length,
  };
}

/** `list` with each marked video's `watched` and `hidden` taken from `marks`; the input is not changed. */
export function applyMarks(list: StoredList, marks: ReadonlyMap<string, Mark>): StoredList {
  if (marks.size === 0) return list;
  return {
    ...list,
    videos: list.videos.map((video) => {
      const mark = marks.get(video.id);
      return mark === undefined || (mark.watched === video.watched && mark.hidden === video.hidden)
        ? video
        : { ...video, watched: mark.watched, hidden: mark.hidden };
    }),
  };
}

/** The prefix of every key the account with this email owns: "a:" and the hex SHA-256 of the normalised email. */
export async function accountKey(email: string): Promise<string> {
  const bytes = new TextEncoder().encode(email.trim().toLowerCase());
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return `a:${Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}
