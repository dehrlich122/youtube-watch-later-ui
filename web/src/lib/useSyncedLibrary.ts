// The signed-in person's list for the page (M3): it lives on the Worker, and this browser keeps a copy so the app
// opens quickly and still shows something when the Worker cannot be reached. The decisions are in libraryApi.ts (the
// calls, the swap, the enrichment loop) and libraryCopy.ts (the copy); this keeps what they say in state.
//
// One "scope" is one signed-in session in this page (an email and a token). Everything asynchronous belongs to the
// scope it started in: when the session ends, changes or the page goes, the scope is cancelled, its requests stop
// and whatever they answer is dropped. The token is only ever in the scope's `ApiContext`, which builds the request
// header; it is never stored, logged, returned or put in a message.
import { useCallback, useEffect, useRef, useState } from "react";
import { type ExportPayload, type ImportLog, type ImportSummary, type ImportVia, type Library, type Video, type VideoPatch, validateExportPayload } from "shared";
import type { ApiResult } from "./apiClient";
import { hasVideosToLabel, labellingProgress, runLabelling } from "./labelling";
import { type ApiContext, applyEnriched, applyMarks, fetchLibrary, fetchLog as fetchLogCall, type PendingMark, runEnrichment, sendImport, sendMark } from "./libraryApi";
import { clearLibraryCopy, COPY_STORAGE_KEY, copyOf, loadLibraryCopy, saveLibraryCopy } from "./libraryCopy";
import type { KeyValueStore } from "./storage";

/** Who is signed in, for requests: the account's email and the session token. null when nobody is. */
export interface SyncSession {
  email: string;
  token: string;
}

/** Whether the page has a list to show: signed out; nothing known yet; ready (the list may still be null: never imported); or the Worker could not be reached (any copy is still shown). */
type SyncLoadState = { kind: "signed-out" } | { kind: "loading" } | { kind: "ready" } | { kind: "unreachable"; message: string };

/** Getting YouTube's details for the videos that lack them, in passes. */
type EnrichmentState =
  | { kind: "idle" }
  | { kind: "running"; done: number; total: number }
  | { kind: "failed"; message: string; done: number; total: number };

/**
 * Labelling the videos YouTube found (genre, format, energy, a summary), in passes, after the details are in. Nothing of
 * it is stored: "paused" and "daily-limit" last until the page is opened again, which simply tries again.
 */
export type LabellingState =
  | { kind: "idle" }
  | { kind: "running"; done: number; total: number }
  | { kind: "paused" }
  | { kind: "daily-limit" }
  | { kind: "failed"; message: string };

/** The clock labelling's waits use; a fake in tests, so no test waits for real. */
interface LabellingClock {
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}

/** What `receive` and `receiveText` say. "invalid": refused (here or by the Worker; nothing was added). "not-sent": the Worker could not be reached or failed; `reasons` is its message. "signed-out": there is no session. */
export type SyncOutcome =
  | { ok: true; library: Library; first: boolean; summary: ImportSummary }
  | { ok: false; kind: "not-json" | "invalid" | "signed-out" | "not-sent"; reasons: string[] };

/** What `mark` says: the video as the Worker now stores it, or why the mark did not hold (the person's choice stays undone). */
export type MarkOutcome = { ok: true; video: Video } | { ok: false; message: string };

export interface SyncedLibrary {
  /** The list to show; null when signed out, when the account has never imported, or before anything is known (see `load`). */
  library: Library | null;
  load: SyncLoadState;
  /** True while a request for the list is in flight (the list shown, if any, is then the copy or the last answer). */
  refreshing: boolean;
  /** Videos on the list still without YouTube's details, as last known. */
  awaitingEnrichment: number;
  enrichment: EnrichmentState;
  /** Starts the enrichment loop again after it failed, from what is still waiting. Does nothing while a loop runs. */
  retryEnrichment: () => void;
  /** How far labelling has got, or why it stopped. Runs only when no details are being fetched or wait to be. */
  labelling: LabellingState;
  /** Starts labelling again after it failed or paused. Does nothing while a loop runs, or while details are still being fetched. */
  retryLabelling: () => void;
  /** Takes a list from the tab (any value; it is checked here, and again by the Worker) and imports it. */
  receive: (value: unknown, via: ImportVia) => Promise<SyncOutcome>;
  /** Takes the paste box's text. */
  receiveText: (text: string) => Promise<SyncOutcome>;
  /** The account's import log, for the download button. */
  fetchLog: () => Promise<ApiResult<ImportLog>>;
  /** Asks the Worker for the list again. */
  refresh: () => Promise<void>;
  /** Sets watched and/or hidden on one video: the list changes at once, and goes back if the Worker refuses. Marks on one video are sent in the order made. */
  mark: (id: string, patch: VideoPatch) => Promise<MarkOutcome>;
}

export interface UseSyncedLibraryArgs {
  store: KeyValueStore;
  /** The Worker's public address. */
  baseUrl: string;
  /** null when signed out. */
  session: SyncSession | null;
  /** Defaults to the browser's `fetch`; a fake in tests. Need not be a stable function. */
  fetchFn?: typeof fetch;
  /** Labelling's sleep and clock; defaults to real ones. A fake in tests. Need not be a stable object. */
  clock?: LabellingClock;
  /** Called once when any request answers `unauthenticated` (the page then signs out). Need not be a stable function. */
  onUnauthenticated: () => void;
}

interface Model {
  /** The email this model belongs to; null when signed out. */
  owner: string | null;
  library: Library | null;
  awaiting: number;
  load: SyncLoadState;
  refreshing: boolean;
  enrichment: EnrichmentState;
  labelling: LabellingState;
}

interface Scope {
  email: string;
  ctx: ApiContext;
  store: KeyValueStore;
  publish: (model: Model) => void;
  onUnauthenticated: () => void;
  model: Model;
  /** The list as the Worker last said it. `model.library` is this with `pending` laid over it. */
  base: Library | null;
  /** Marks made and not yet answered, in the order made. Laid over every list the scope adopts. */
  pending: PendingMark[];
  /** The last request of each video's marks, so the next mark on that video waits for it. */
  chains: Map<string, Promise<void>>;
  cancelled: boolean;
  /** Raised by every change of the list; an answer to an older request than the latest change is dropped. */
  version: number;
  /** Requests for the list in flight. */
  loading: number;
  /** An enrichment loop is running. */
  looping: boolean;
  /** An import arrived while the loop ran: when the loop ends, the list is asked for again, and the loop starts again if videos wait. */
  rerun: boolean;
  /** A labelling loop is running. Never at the same time as `looping`. */
  labelling: boolean;
  /** Details need fetching while the labelling loop runs: the loop ends after its pass in flight, and enrichment starts. */
  enrichWaiting: boolean;
  clock: () => LabellingClock | undefined;
}

const IDLE = { kind: "idle" } as const;
const SIGNED_OUT: Model = { owner: null, library: null, awaiting: 0, load: { kind: "signed-out" }, refreshing: false, enrichment: IDLE, labelling: IDLE };

function initialModel(store: KeyValueStore, email: string | null): Model {
  if (email === null) return SIGNED_OUT;
  const copy = loadLibraryCopy(store, email);
  const known: Model = { owner: email, library: null, awaiting: 0, load: { kind: "loading" }, refreshing: false, enrichment: IDLE, labelling: IDLE };
  return copy ? { ...known, library: copy.library ?? null, awaiting: copy.awaitingEnrichment, load: { kind: "ready" } } : known;
}

function change(scope: Scope, patch: Partial<Model>): void {
  if (scope.cancelled) return;
  scope.model = { ...scope.model, ...patch };
  scope.publish(scope.model);
}

/** Takes `base` as the list the Worker last said, and shows it with the pending marks over it. */
function show(scope: Scope, base: Library | null, patch: Partial<Model> = {}): void {
  scope.base = base;
  change(scope, { ...patch, library: base && applyMarks(base, scope.pending) });
}

function keepCopy(scope: Scope): void {
  saveLibraryCopy(scope.store, copyOf(scope.email, scope.model.library ?? undefined, scope.model.awaiting));
}

/** The Worker refused the session: forget the list and the copy, stop everything, tell the page once. */
function dropSession(scope: Scope): void {
  if (scope.cancelled) return;
  scope.cancelled = true;
  clearLibraryCopy(scope.store);
  scope.publish({ ...SIGNED_OUT, owner: scope.email });
  scope.onUnauthenticated();
}

/** Takes the Worker's list as the list, keeps the copy, and runs the loop while videos wait (unless told not to). */
function adopt(scope: Scope, library: Library | undefined, awaiting: number, startLoop: boolean): void {
  scope.version++;
  show(scope, library ?? null, { awaiting: library ? awaiting : 0, load: { kind: "ready" }, refreshing: scope.loading > 0 });
  keepCopy(scope);
  if (startLoop) void enrich(scope);
}

async function load(scope: Scope): Promise<void> {
  if (scope.cancelled) return;
  const mine = ++scope.version;
  scope.loading++;
  change(scope, { refreshing: true });
  const result = await fetchLibrary(scope.ctx);
  scope.loading--;
  if (scope.cancelled) return;
  if (!result.ok && result.error.code === "unauthenticated") return dropSession(scope);
  if (scope.version !== mine) return change(scope, { refreshing: scope.loading > 0 });
  if (!result.ok) return change(scope, { refreshing: scope.loading > 0, load: { kind: "unreachable", message: result.error.message } });
  // After a failed loop, retrying is the person's choice (`retryEnrichment`): opening or refreshing does not restart it.
  adopt(scope, result.value.library, result.value.awaitingEnrichment, scope.model.enrichment.kind !== "failed");
}

async function enrich(scope: Scope): Promise<void> {
  if (scope.cancelled) return;
  if (scope.looping) {
    scope.rerun = true;
    return;
  }
  const total = scope.model.awaiting;
  // Nothing to fetch: this is where labelling starts when the page opens (it does nothing if it is running or nothing waits).
  if (total <= 0) return label(scope, false);
  // Labelling runs one pass more and gives way: `label` starts this again when it has ended.
  if (scope.labelling) {
    scope.enrichWaiting = true;
    return;
  }
  scope.looping = true;
  scope.rerun = false;
  change(scope, { enrichment: { kind: "running", done: 0, total } });
  const end = await runEnrichment(scope.ctx, {
    total,
    shouldStop: () => scope.cancelled,
    onPass: (pass) => {
      scope.version++;
      show(scope, scope.base && applyEnriched(scope.base, pass.videos), { awaiting: pass.remaining, enrichment: { kind: "running", done: pass.done, total } });
      keepCopy(scope);
    },
  });
  scope.looping = false;
  if (scope.cancelled) return;
  if (!end.ok && end.error.code === "unauthenticated") return dropSession(scope);
  change(scope, { enrichment: end.ok ? { kind: "idle" } : { kind: "failed", message: end.error.message, done: end.done, total } });
  // An import arrived while the loop ran, and the passes may have been counted before it: ask what waits now.
  if (end.ok && scope.rerun) {
    scope.rerun = false;
    await load(scope);
  }
  // The details are in: label the videos found (the guard in `label` checks that nothing else waits).
  if (end.ok) await label(scope, false);
}

/**
 * Labels the videos that wait, in passes (`runLabelling`), when nothing else is happening: no enrichment loop, no
 * videos still waiting for details, no labelling loop already. `manual` (the person pressed "Try again") starts it
 * even after it failed or paused this session; otherwise those stop it from starting again of itself.
 */
async function label(scope: Scope, manual: boolean): Promise<void> {
  if (scope.cancelled || scope.labelling || scope.looping || scope.model.awaiting > 0) return;
  if (!manual && scope.model.labelling.kind !== "idle") return;
  const start = scope.base;
  if (!start || !hasVideosToLabel(start.videos)) return;
  scope.labelling = true;
  scope.enrichWaiting = false;
  change(scope, { labelling: { kind: "running", ...labellingProgress(start.videos) } });
  const clock = scope.clock();
  const end = await runLabelling(scope.ctx, {
    shouldStop: () => scope.cancelled,
    shouldYield: () => scope.enrichWaiting,
    sleep: clock?.sleep,
    now: clock?.now,
    onPass: (videos) => {
      scope.version++;
      const base = scope.base && applyEnriched(scope.base, videos);
      show(scope, base, { labelling: { kind: "running", ...labellingProgress(base?.videos ?? []) } });
      keepCopy(scope);
    },
  });
  scope.labelling = false;
  if (scope.cancelled) return;
  if (end.kind === "failed" && end.error.code === "unauthenticated") return dropSession(scope);
  change(scope, { labelling: labellingStateAfter(end) });
  // Details were asked for while it ran: they go first, and labelling follows them.
  if (scope.enrichWaiting) {
    scope.enrichWaiting = false;
    await enrich(scope);
  }
}

function labellingStateAfter(end: Awaited<ReturnType<typeof runLabelling>>): LabellingState {
  switch (end.kind) {
    case "paused":
      return { kind: "paused" };
    case "daily-limit":
      return { kind: "daily-limit" };
    case "failed":
      return { kind: "failed", message: end.error.message };
    default:
      return IDLE;
  }
}

const SIGNED_OUT_REASON = "You are signed out. Sign in to import a list.";

async function importList(scope: Scope | null, value: unknown, via: ImportVia): Promise<SyncOutcome> {
  if (!scope || scope.cancelled) return { ok: false, kind: "signed-out", reasons: [SIGNED_OUT_REASON] };
  const check = validateExportPayload(value);
  if (!check.ok) return { ok: false, kind: "invalid", reasons: check.reasons };
  const payload: ExportPayload = check.payload;
  const result = await sendImport(scope.ctx, payload, via);
  if (scope.cancelled) return { ok: false, kind: "signed-out", reasons: [SIGNED_OUT_REASON] };
  if (!result.ok) {
    const { error } = result;
    if (error.code === "unauthenticated") {
      dropSession(scope);
      return { ok: false, kind: "signed-out", reasons: [error.message] };
    }
    if (error.code === "invalid-request") return { ok: false, kind: "invalid", reasons: error.reasons ?? [error.message] };
    return { ok: false, kind: "not-sent", reasons: [error.message] };
  }
  const { library, first, summary, awaitingEnrichment } = result.value;
  // A new list is a fresh start for labelling: an earlier pause or failure does not hold it back.
  if (!scope.labelling && scope.model.labelling.kind !== "idle") change(scope, { labelling: IDLE });
  adopt(scope, library, awaitingEnrichment, true);
  return { ok: true, library, first, summary };
}

const MARK_SIGNED_OUT_REASON = "You are signed out. Sign in to mark videos.";
const MARK_NOT_ON_LIST_REASON = "That video is not on your list.";
const MARK_NOTHING_REASON = "Nothing to change.";

/** Runs `task` once the task before it for the same video has settled; other videos do not wait. `task` never throws. */
function inOrderFor<T>(scope: Scope, id: string, task: () => Promise<T>): Promise<T> {
  const result = (scope.chains.get(id) ?? Promise.resolve()).then(task);
  const tail = result.then(() => undefined);
  scope.chains.set(id, tail);
  void tail.then(() => {
    if (scope.chains.get(id) === tail) scope.chains.delete(id);
  });
  return result;
}

/**
 * Marks one video: the list shows it at once (the mark is laid over every list adopted until the Worker answers), then
 * `PATCH /video/:id` goes out, after any earlier mark on the same video. A refusal takes the mark off again, so the
 * fields show what the Worker last said.
 */
async function markVideo(scope: Scope | null, id: string, patch: VideoPatch): Promise<MarkOutcome> {
  if (!scope || scope.cancelled) return { ok: false, message: MARK_SIGNED_OUT_REASON };
  const set: VideoPatch = {};
  if (typeof patch.watched === "boolean") set.watched = patch.watched;
  if (typeof patch.hidden === "boolean") set.hidden = patch.hidden;
  if (set.watched === undefined && set.hidden === undefined) return { ok: false, message: MARK_NOTHING_REASON };
  if (!scope.base?.videos.some((video) => video.id === id)) return { ok: false, message: MARK_NOT_ON_LIST_REASON };
  const mark: PendingMark = { id, patch: set };
  scope.pending.push(mark);
  show(scope, scope.base);
  keepCopy(scope);
  const result = await inOrderFor(scope, id, async () => (scope.cancelled ? null : sendMark(scope.ctx, id, set)));
  scope.pending = scope.pending.filter((other) => other !== mark);
  if (scope.cancelled || result === null) return { ok: false, message: MARK_SIGNED_OUT_REASON };
  if (!result.ok) {
    if (result.error.code === "unauthenticated") dropSession(scope);
    else {
      show(scope, scope.base);
      keepCopy(scope);
    }
    return { ok: false, message: result.error.message };
  }
  // A request for the list sent before this answer may carry the old marks: its answer is dropped.
  if (scope.loading > 0) scope.version++;
  show(scope, scope.base && applyEnriched(scope.base, [result.value]));
  keepCopy(scope);
  return { ok: true, video: result.value };
}

export function useSyncedLibrary({ store, baseUrl, session, fetchFn, clock, onUnauthenticated }: UseSyncedLibraryArgs): SyncedLibrary {
  const email = session?.email ?? null;
  const token = session?.token ?? null;
  const [model, setModel] = useState(() => initialModel(store, email));
  const scopeRef = useRef<Scope | null>(null);
  const fetchRef = useRef(fetchFn);
  const unauthRef = useRef(onUnauthenticated);
  const clockRef = useRef(clock);
  fetchRef.current = fetchFn;
  clockRef.current = clock;
  unauthRef.current = onUnauthenticated;

  // Another account (or none) than the model was made for: start from that account's copy before anything is drawn.
  let shown = model;
  if (model.owner !== email) {
    shown = initialModel(store, email);
    setModel(shown);
  }

  useEffect(() => {
    if (email === null || token === null) {
      clearLibraryCopy(store);
      return;
    }
    const doFetch: typeof fetch = (...args) => (fetchRef.current ? fetchRef.current(...args) : fetch(...args));
    const scope: Scope = {
      email,
      ctx: { baseUrl, token, fetch: doFetch },
      store,
      publish: setModel,
      onUnauthenticated: () => unauthRef.current(),
      model: initialModel(store, email),
      base: null,
      pending: [],
      chains: new Map(),
      cancelled: false,
      version: 0,
      loading: 0,
      looping: false,
      rerun: false,
      labelling: false,
      enrichWaiting: false,
      clock: () => clockRef.current,
    };
    scope.base = scope.model.library;
    scopeRef.current = scope;
    void load(scope);

    // Another tab wrote the copy (or the store was cleared): show it. This tab does not start a loop because of it.
    const follow = (event: StorageEvent) => {
      if (event.key !== null && event.key !== COPY_STORAGE_KEY) return;
      const copy = loadLibraryCopy(store, email);
      if (!copy || scope.cancelled) return;
      scope.version++;
      show(scope, copy.library ?? null, { awaiting: copy.awaitingEnrichment, load: scope.model.load.kind === "loading" ? { kind: "ready" } : scope.model.load });
    };
    window.addEventListener("storage", follow);
    return () => {
      window.removeEventListener("storage", follow);
      scope.cancelled = true;
      if (scopeRef.current === scope) scopeRef.current = null;
    };
  }, [store, baseUrl, email, token]);

  const receive = useCallback((value: unknown, via: ImportVia) => importList(scopeRef.current, value, via), []);
  const receiveText = useCallback(async (text: string): Promise<SyncOutcome> => {
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      return { ok: false, kind: "not-json", reasons: ["That text is not a list from the bookmarklet. Paste exactly what it copied, with nothing added."] };
    }
    return importList(scopeRef.current, value, "paste");
  }, []);
  const fetchLog = useCallback(async (): Promise<ApiResult<ImportLog>> => {
    const scope = scopeRef.current;
    if (!scope || scope.cancelled) return { ok: false, status: 401, error: { code: "unauthenticated", message: "You are signed out. Sign in to download the import log." } };
    const result = await fetchLogCall(scope.ctx);
    if (!result.ok && result.error.code === "unauthenticated") dropSession(scope);
    return result;
  }, []);
  const refresh = useCallback(async () => {
    const scope = scopeRef.current;
    if (scope) await load(scope);
  }, []);
  const mark = useCallback((id: string, patch: VideoPatch) => markVideo(scopeRef.current, id, patch), []);
  const retryEnrichment = useCallback(() => {
    const scope = scopeRef.current;
    if (scope && !scope.looping) void enrich(scope);
  }, []);
  const retryLabelling = useCallback(() => {
    const scope = scopeRef.current;
    if (scope) void label(scope, true);
  }, []);

  return {
    library: shown.library,
    load: shown.load,
    refreshing: shown.refreshing,
    awaitingEnrichment: shown.awaiting,
    enrichment: shown.enrichment,
    retryEnrichment,
    labelling: shown.labelling,
    retryLabelling,
    receive,
    receiveText,
    fetchLog,
    refresh,
    mark,
  };
}
