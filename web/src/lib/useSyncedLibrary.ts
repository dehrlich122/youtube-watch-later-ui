// The signed-in person's list for the page (M3): it lives on the Worker, and this browser keeps a copy so the app
// opens quickly and still shows something when the Worker cannot be reached. The decisions are in libraryApi.ts (the
// calls, the swap, the enrichment loop) and libraryCopy.ts (the copy); this keeps what they say in state.
//
// One "scope" is one signed-in session in this page (an email and a token). Everything asynchronous belongs to the
// scope it started in: when the session ends, changes or the page goes, the scope is cancelled, its requests stop
// and whatever they answer is dropped. The token is only ever in the scope's `ApiContext`, which builds the request
// header; it is never stored, logged, returned or put in a message.
import { useCallback, useEffect, useRef, useState } from "react";
import { type ExportPayload, type ImportLog, type ImportSummary, type ImportVia, type Library, validateExportPayload } from "shared";
import type { ApiResult } from "./apiClient";
import { type ApiContext, applyEnriched, fetchLibrary, fetchLog as fetchLogCall, runEnrichment, sendImport } from "./libraryApi";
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

/** What `receive` and `receiveText` say. "invalid": refused (here or by the Worker; nothing was added). "not-sent": the Worker could not be reached or failed; `reasons` is its message. "signed-out": there is no session. */
export type SyncOutcome =
  | { ok: true; library: Library; first: boolean; summary: ImportSummary }
  | { ok: false; kind: "not-json" | "invalid" | "signed-out" | "not-sent"; reasons: string[] };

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
  /** Takes a list from the tab (any value; it is checked here, and again by the Worker) and imports it. */
  receive: (value: unknown, via: ImportVia) => Promise<SyncOutcome>;
  /** Takes the paste box's text. */
  receiveText: (text: string) => Promise<SyncOutcome>;
  /** The account's import log, for the download button. */
  fetchLog: () => Promise<ApiResult<ImportLog>>;
  /** Asks the Worker for the list again. */
  refresh: () => Promise<void>;
}

export interface UseSyncedLibraryArgs {
  store: KeyValueStore;
  /** The Worker's public address. */
  baseUrl: string;
  /** null when signed out. */
  session: SyncSession | null;
  /** Defaults to the browser's `fetch`; a fake in tests. Need not be a stable function. */
  fetchFn?: typeof fetch;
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
}

interface Scope {
  email: string;
  ctx: ApiContext;
  store: KeyValueStore;
  publish: (model: Model) => void;
  onUnauthenticated: () => void;
  model: Model;
  cancelled: boolean;
  /** Raised by every change of the list; an answer to an older request than the latest change is dropped. */
  version: number;
  /** Requests for the list in flight. */
  loading: number;
  /** An enrichment loop is running. */
  looping: boolean;
  /** An import arrived while the loop ran: when the loop ends, the list is asked for again, and the loop starts again if videos wait. */
  rerun: boolean;
}

const SIGNED_OUT: Model = { owner: null, library: null, awaiting: 0, load: { kind: "signed-out" }, refreshing: false, enrichment: { kind: "idle" } };

function initialModel(store: KeyValueStore, email: string | null): Model {
  if (email === null) return SIGNED_OUT;
  const copy = loadLibraryCopy(store, email);
  const known: Model = { owner: email, library: null, awaiting: 0, load: { kind: "loading" }, refreshing: false, enrichment: { kind: "idle" } };
  return copy ? { ...known, library: copy.library ?? null, awaiting: copy.awaitingEnrichment, load: { kind: "ready" } } : known;
}

function change(scope: Scope, patch: Partial<Model>): void {
  if (scope.cancelled) return;
  scope.model = { ...scope.model, ...patch };
  scope.publish(scope.model);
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
  change(scope, { library: library ?? null, awaiting: library ? awaiting : 0, load: { kind: "ready" }, refreshing: scope.loading > 0 });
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
  if (total <= 0) return;
  scope.looping = true;
  scope.rerun = false;
  change(scope, { enrichment: { kind: "running", done: 0, total } });
  const end = await runEnrichment(scope.ctx, {
    total,
    shouldStop: () => scope.cancelled,
    onPass: (pass) => {
      scope.version++;
      const library = scope.model.library && applyEnriched(scope.model.library, pass.videos);
      change(scope, { library, awaiting: pass.remaining, enrichment: { kind: "running", done: pass.done, total } });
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
  adopt(scope, library, awaitingEnrichment, true);
  return { ok: true, library, first, summary };
}

export function useSyncedLibrary({ store, baseUrl, session, fetchFn, onUnauthenticated }: UseSyncedLibraryArgs): SyncedLibrary {
  const email = session?.email ?? null;
  const token = session?.token ?? null;
  const [model, setModel] = useState(() => initialModel(store, email));
  const scopeRef = useRef<Scope | null>(null);
  const fetchRef = useRef(fetchFn);
  const unauthRef = useRef(onUnauthenticated);
  fetchRef.current = fetchFn;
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
      cancelled: false,
      version: 0,
      loading: 0,
      looping: false,
      rerun: false,
    };
    scopeRef.current = scope;
    void load(scope);

    // Another tab wrote the copy (or the store was cleared): show it. This tab does not start a loop because of it.
    const follow = (event: StorageEvent) => {
      if (event.key !== null && event.key !== COPY_STORAGE_KEY) return;
      const copy = loadLibraryCopy(store, email);
      if (!copy || scope.cancelled) return;
      scope.version++;
      change(scope, { library: copy.library ?? null, awaiting: copy.awaitingEnrichment, load: scope.model.load.kind === "loading" ? { kind: "ready" } : scope.model.load });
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
  const retryEnrichment = useCallback(() => {
    const scope = scopeRef.current;
    if (scope && !scope.looping) void enrich(scope);
  }, []);

  return {
    library: shown.library,
    load: shown.load,
    refreshing: shown.refreshing,
    awaitingEnrichment: shown.awaiting,
    enrichment: shown.enrichment,
    retryEnrichment,
    receive,
    receiveText,
    fetchLog,
    refresh,
  };
}
