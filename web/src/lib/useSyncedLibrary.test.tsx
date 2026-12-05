// The list for the page against a scripted Worker and a memory store. The criteria are those of M3-5a (one group each).
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { gate, libraryOf, payloadOf, storedVideo, type WorkerAnswer, type WorkerKey, type WorkerStep, worker } from "./importTestBuilders";
import { COPY_STORAGE_KEY, copyOf, loadLibraryCopy, saveLibraryCopy } from "./libraryCopy";
import { memoryStore } from "./storage";
import { type MarkOutcome, type SyncedLibrary, type SyncOutcome, type SyncSession, useSyncedLibrary } from "./useSyncedLibrary";

const BASE = "https://worker.example.com";
const EMAIL = "reader@example.com";
const TOKEN = "tok-secret-1";
const SESSION: SyncSession = { email: EMAIL, token: TOKEN };

const A = "aaaaaaaaaaa";
const B = "bbbbbbbbbbb";
const C = "ccccccccccc";
const raw = (id: string) => storedVideo(id);
const found = (id: string) => storedVideo(id, { enrichment: "found", viewCount: 5 });
const LIST = libraryOf([raw(A), raw(B), raw(C)]);

type Key = WorkerKey;
type Answer = WorkerAnswer;
type Step = WorkerStep;

const unauthenticated: Answer = { status: 401, body: { code: "unauthenticated", message: "Sign in again." } };
const enrichPass = (handled: number, remaining: number, ids: string[]): Answer => ({ body: { handled, remaining, videos: ids.map(found) } });

function mount(options: { store?: ReturnType<typeof memoryStore>; session?: SyncSession | null; script: Partial<Record<Key, Step[]>>; onUnauthenticated?: () => void }) {
  const store = options.store ?? memoryStore();
  const server = worker(options.script);
  const onUnauthenticated = options.onUnauthenticated ?? vi.fn();
  const renders: SyncedLibrary[] = [];
  const view = renderHook(({ session }: { session: SyncSession | null }) => { const value = useSyncedLibrary({ store, baseUrl: BASE, session, fetchFn: server.fake, onUnauthenticated }); renders.push(value); return value; }, {
    initialProps: { session: options.session === undefined ? SESSION : options.session },
  });
  return { store, server, onUnauthenticated, renders, ...view };
}

const libraryAnswer = (library: unknown, awaitingEnrichment: number): Answer => ({ body: library === undefined ? { awaitingEnrichment } : { library, awaitingEnrichment } });

function otherTabWrites(key: string | null) {
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key }));
  });
}

describe("1: signed in with a copy for this email", () => {
  it("returns the copy on the first render, asks the Worker once, shows its answer and saves it as the copy", async () => {
    const store = memoryStore();
    saveLibraryCopy(store, copyOf(EMAIL, LIST, 0));
    const newer = libraryOf([raw(A), raw(B)], { updatedAt: "2026-02-01T00:00:00.000Z" });
    const h = mount({ store, script: { "GET /library": [libraryAnswer(newer, 0)] } });
    expect(h.renders[0]).toMatchObject({ library: LIST, load: { kind: "ready" } });
    await waitFor(() => expect(h.result.current.library).toEqual(newer));
    expect(h.server.count("GET /library")).toBe(1);
    expect(h.result.current.refreshing).toBe(false);
    expect(loadLibraryCopy(store, EMAIL)?.library).toEqual(newer);
    expect(h.server.calls[0].auth).toBe(`Bearer ${TOKEN}`);
  });
});

describe("2: signed in with no copy", () => {
  it("is loading, then ready with the Worker's list, saved as the copy", async () => {
    const h = mount({ script: { "GET /library": [libraryAnswer(LIST, 0)] } });
    expect(h.result.current).toMatchObject({ library: null, load: { kind: "loading" } });
    await waitFor(() => expect(h.result.current.load).toEqual({ kind: "ready" }));
    expect(h.result.current.library).toEqual(LIST);
    expect(loadLibraryCopy(h.store, EMAIL)).toEqual(copyOf(EMAIL, LIST, 0));
  });

  it("ends ready with no list for an account that has never imported, and saves that empty state", async () => {
    const h = mount({ script: { "GET /library": [libraryAnswer(undefined, 0)] } });
    await waitFor(() => expect(h.result.current.load).toEqual({ kind: "ready" }));
    expect(h.result.current.library).toBeNull();
    expect(h.result.current.awaitingEnrichment).toBe(0);
    expect(loadLibraryCopy(h.store, EMAIL)).toEqual({ schema: 1, email: EMAIL, awaitingEnrichment: 0 });
  });
});

describe("3: the Worker cannot be reached", () => {
  it("keeps the copy on screen, says so with the message, and refresh tries again", async () => {
    const store = memoryStore();
    saveLibraryCopy(store, copyOf(EMAIL, LIST, 0));
    const h = mount({ store, script: { "GET /library": ["network-error", libraryAnswer(libraryOf([raw(A)]), 0)] } });
    await waitFor(() => expect(h.result.current.load.kind).toBe("unreachable"));
    expect(h.result.current.load).toEqual({ kind: "unreachable", message: "Could not reach the server. Check your connection and try again." });
    expect(h.result.current.library).toEqual(LIST);
    expect(loadLibraryCopy(store, EMAIL)?.library).toEqual(LIST);
    await act(() => h.result.current.refresh());
    expect(h.result.current.load).toEqual({ kind: "ready" });
    expect(h.result.current.library?.videos).toHaveLength(1);
    expect(h.server.count("GET /library")).toBe(2);
  });

  it("answers a server error the same way, and with nothing to show says so with no list", async () => {
    const h = mount({ script: { "GET /library": [{ status: 500, body: { code: "internal", message: "Something went wrong on the server." } }] } });
    await waitFor(() => expect(h.result.current.load.kind).toBe("unreachable"));
    expect(h.result.current).toMatchObject({ library: null, load: { message: "Something went wrong on the server." } });
  });
});

describe("4: a request answers unauthenticated", () => {
  it("on the list: tells the page once, clears the copy and shows nothing of the list", async () => {
    const store = memoryStore();
    saveLibraryCopy(store, copyOf(EMAIL, LIST, 0));
    const h = mount({ store, script: { "GET /library": [unauthenticated] } });
    await waitFor(() => expect(h.onUnauthenticated).toHaveBeenCalledTimes(1));
    expect(store.getItem(COPY_STORAGE_KEY)).toBeNull();
    expect(h.result.current).toMatchObject({ library: null, load: { kind: "signed-out" }, awaitingEnrichment: 0, enrichment: { kind: "idle" } });
    await act(() => h.result.current.refresh());
    expect(h.server.count("GET /library")).toBe(1);
    expect(h.onUnauthenticated).toHaveBeenCalledTimes(1);
  });

  it("on an import, a pass of the loop, and the log", async () => {
    const onImport = vi.fn();
    const imp = mount({ onUnauthenticated: onImport, script: { "GET /library": [libraryAnswer(undefined, 0)], "POST /import": [unauthenticated] } });
    await waitFor(() => expect(imp.result.current.load.kind).toBe("ready"));
    let outcome: SyncOutcome | undefined;
    await act(async () => {
      outcome = await imp.result.current.receive(payloadOf([{ id: A }]), "tab");
    });
    expect(outcome).toEqual({ ok: false, kind: "signed-out", reasons: ["Sign in again."] });
    expect(onImport).toHaveBeenCalledTimes(1);
    expect(imp.store.getItem(COPY_STORAGE_KEY)).toBeNull();

    const onLoop = vi.fn();
    const loop = mount({ onUnauthenticated: onLoop, script: { "GET /library": [libraryAnswer(LIST, 3)], "POST /enrich": [unauthenticated] } });
    await waitFor(() => expect(onLoop).toHaveBeenCalledTimes(1));
    expect(loop.result.current).toMatchObject({ library: null, enrichment: { kind: "idle" } });
    expect(loop.store.getItem(COPY_STORAGE_KEY)).toBeNull();

    const onLog = vi.fn();
    const log = mount({ onUnauthenticated: onLog, script: { "GET /library": [libraryAnswer(LIST, 0)], "GET /log": [unauthenticated] } });
    await waitFor(() => expect(log.result.current.load.kind).toBe("ready"));
    await act(async () => void (await log.result.current.fetchLog()));
    expect(onLog).toHaveBeenCalledTimes(1);
    expect(log.result.current.library).toBeNull();
  });
});

describe("5: the session ends or changes", () => {
  it("clears the copy, shows no list and makes no further loop request when the session becomes null", async () => {
    const pass = gate();
    const h = mount({ script: { "GET /library": [libraryAnswer(LIST, 3)], "POST /enrich": [async () => (await pass.opened, enrichPass(1, 2, [A])), enrichPass(2, 0, [B, C])] } });
    await waitFor(() => expect(h.server.count("POST /enrich")).toBe(1));
    h.rerender({ session: null });
    expect(h.result.current).toMatchObject({ library: null, load: { kind: "signed-out" }, enrichment: { kind: "idle" } });
    expect(h.store.getItem(COPY_STORAGE_KEY)).toBeNull();
    await act(async () => {
      pass.open();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(h.server.count("POST /enrich")).toBe(1);
    expect(h.store.getItem(COPY_STORAGE_KEY)).toBeNull();
    expect(h.result.current.library).toBeNull();
  });

  it("starts signed out with nothing, and clears a copy left in the store", () => {
    const store = memoryStore();
    saveLibraryCopy(store, copyOf(EMAIL, LIST, 0));
    const h = mount({ store, session: null, script: {} });
    expect(h.result.current).toMatchObject({ library: null, load: { kind: "signed-out" } });
    expect(store.getItem(COPY_STORAGE_KEY)).toBeNull();
    expect(h.server.calls).toHaveLength(0);
  });

  it("never shows another account's copy, and replaces it with the new account's list", async () => {
    const store = memoryStore();
    saveLibraryCopy(store, copyOf("someone.else@example.com", LIST, 0));
    const mine = libraryOf([raw(A)]);
    const h = mount({ store, script: { "GET /library": [libraryAnswer(mine, 0)] } });
    expect(h.renders.every((r) => r.library === null)).toBe(true);
    expect(h.result.current.load.kind).toBe("loading");
    await waitFor(() => expect(h.result.current.library).toEqual(mine));
    expect(loadLibraryCopy(store, "someone.else@example.com")).toBeNull();
    expect(loadLibraryCopy(store, EMAIL)?.library).toEqual(mine);
  });

  it("drops one account's list the moment another signs in", async () => {
    const h = mount({ script: { "GET /library": [libraryAnswer(LIST, 0)] } });
    await waitFor(() => expect(h.result.current.library).toEqual(LIST));
    const seen: unknown[] = [];
    h.rerender({ session: { email: "second@example.com", token: "tok-2" } });
    seen.push(...h.renders.slice(-2).map((r) => r.library));
    expect(seen).not.toContainEqual(LIST);
    await waitFor(() => expect(h.result.current.load.kind).toBe("ready"));
  });
});

describe("6: receiving a list", () => {
  const PAYLOAD = payloadOf([{ id: A }, { id: B }]);
  const SUMMARY = { added: 2 };
  const imported = (library: unknown, awaitingEnrichment: number): Answer => ({ body: { library, summary: SUMMARY, first: true, awaitingEnrichment } });

  it("posts { payload, via } once, shows the response's list at once, saves it and returns the outcome", async () => {
    const list = libraryOf([raw(A), raw(B)]);
    const h = mount({ script: { "GET /library": [libraryAnswer(undefined, 0)], "POST /import": [imported(list, 0)] } });
    await waitFor(() => expect(h.result.current.load.kind).toBe("ready"));
    let outcome: SyncOutcome | undefined;
    await act(async () => {
      outcome = await h.result.current.receive(PAYLOAD, "tab");
    });
    expect(outcome).toEqual({ ok: true, library: list, first: true, summary: SUMMARY });
    expect(h.server.count("POST /import")).toBe(1);
    expect(h.server.calls.find((call) => call.key === "POST /import")?.body).toEqual({ payload: PAYLOAD, via: "tab" });
    expect(h.result.current.library).toEqual(list);
    expect(loadLibraryCopy(h.store, EMAIL)?.library).toEqual(list);
  });

  it("makes no request for a payload the local check refuses", async () => {
    const h = mount({ script: { "GET /library": [libraryAnswer(undefined, 0)] } });
    await waitFor(() => expect(h.result.current.load.kind).toBe("ready"));
    let outcome: SyncOutcome | undefined;
    await act(async () => {
      outcome = await h.result.current.receive({ version: 1 }, "paste");
    });
    expect(outcome?.ok).toBe(false);
    expect(outcome).toMatchObject({ kind: "invalid" });
    expect(outcome?.ok === false && outcome.reasons.length).toBeGreaterThan(0);
    expect(h.server.count("POST /import")).toBe(0);
  });

  it("passes on the Worker's reasons for invalid-request, and its message for anything else", async () => {
    const h = mount({
      script: {
        "GET /library": [libraryAnswer(undefined, 0)],
        "POST /import": [{ status: 400, body: { code: "invalid-request", message: "Refused.", reasons: ["videos: too many"] } }, { status: 429, body: { code: "rate-limited", message: "Too many requests. Try again later." } }, "network-error"],
      },
    });
    await waitFor(() => expect(h.result.current.load.kind).toBe("ready"));
    const outcomes: SyncOutcome[] = [];
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        outcomes.push(await h.result.current.receive(PAYLOAD, "tab"));
      });
    }
    expect(outcomes[0]).toEqual({ ok: false, kind: "invalid", reasons: ["videos: too many"] });
    expect(outcomes[1]).toEqual({ ok: false, kind: "not-sent", reasons: ["Too many requests. Try again later."] });
    expect(outcomes[2]).toMatchObject({ ok: false, kind: "not-sent" });
    expect(h.result.current.library).toBeNull();
    expect(h.onUnauthenticated).not.toHaveBeenCalled();
  });

  it("says not-json for text that is not JSON, imports valid text as a paste, and says signed-out with no session", async () => {
    const list = libraryOf([raw(A), raw(B)]);
    const h = mount({ script: { "GET /library": [libraryAnswer(undefined, 0)], "POST /import": [imported(list, 0)] } });
    await waitFor(() => expect(h.result.current.load.kind).toBe("ready"));
    let bad: SyncOutcome | undefined;
    await act(async () => {
      bad = await h.result.current.receiveText("{nope");
    });
    expect(bad).toEqual({ ok: false, kind: "not-json", reasons: ["That text is not a list from the bookmarklet. Paste exactly what it copied, with nothing added."] });
    expect(h.server.count("POST /import")).toBe(0);
    let good: SyncOutcome | undefined;
    await act(async () => {
      good = await h.result.current.receiveText(JSON.stringify(PAYLOAD));
    });
    expect(good?.ok).toBe(true);
    expect(h.server.calls.find((call) => call.key === "POST /import")?.body).toMatchObject({ via: "paste" });

    const out = mount({ session: null, script: {} });
    let outcome: SyncOutcome | undefined;
    await act(async () => {
      outcome = await out.result.current.receive(PAYLOAD, "tab");
    });
    expect(outcome).toMatchObject({ ok: false, kind: "signed-out" });
    expect(out.server.calls).toHaveLength(0);
  });

  it("fetchLog returns the Worker's log, and an unauthenticated error when signed out", async () => {
    const log = { version: 1, entries: [] };
    const h = mount({ script: { "GET /library": [libraryAnswer(undefined, 0)], "GET /log": [{ body: log }] } });
    await waitFor(() => expect(h.result.current.load.kind).toBe("ready"));
    let result: Awaited<ReturnType<typeof h.result.current.fetchLog>> | undefined;
    await act(async () => {
      result = await h.result.current.fetchLog();
    });
    expect(result).toEqual({ ok: true, value: log });
    const out = mount({ session: null, script: {} });
    expect(await out.result.current.fetchLog()).toMatchObject({ ok: false, error: { code: "unauthenticated" } });
  });
});

describe("7: the enrichment loop", () => {
  it("runs after an import: total is what waited at the start, done rises per pass, each pass's videos are swapped in and the copy saved", async () => {
    const first = gate();
    const second = gate();
    const h = mount({
      script: {
        "GET /library": [libraryAnswer(undefined, 0)],
        "POST /import": [{ body: { library: LIST, summary: {}, first: true, awaitingEnrichment: 3 } }],
        "POST /enrich": [async () => (await first.opened, enrichPass(2, 1, [A, B])), async () => (await second.opened, enrichPass(1, 0, [C]))],
      },
    });
    await waitFor(() => expect(h.result.current.load.kind).toBe("ready"));
    await act(async () => void (await h.result.current.receive(payloadOf([{ id: A }]), "tab")));
    expect(h.result.current.enrichment).toEqual({ kind: "running", done: 0, total: 3 });
    expect(h.result.current.awaitingEnrichment).toBe(3);
    await act(async () => first.open());
    await waitFor(() => expect(h.result.current.enrichment).toEqual({ kind: "running", done: 2, total: 3 }));
    expect(h.result.current.library?.videos.map((v) => v.enrichment)).toEqual(["found", "found", undefined]);
    expect(loadLibraryCopy(h.store, EMAIL)).toMatchObject({ awaitingEnrichment: 1 });
    expect(loadLibraryCopy(h.store, EMAIL)?.library?.videos.map((v) => v.enrichment)).toEqual(["found", "found", undefined]);
    await act(async () => second.open());
    await waitFor(() => expect(h.result.current.enrichment).toEqual({ kind: "idle" }));
    expect(h.result.current.library?.videos.map((v) => v.id)).toEqual([A, B, C]);
    expect(h.result.current.library?.videos.every((v) => v.enrichment === "found")).toBe(true);
    expect(h.result.current.awaitingEnrichment).toBe(0);
    expect(h.server.count("POST /enrich")).toBe(2);
  });

  it("runs on opening when the Worker's answer says videos wait, and not when only the copy does", async () => {
    const waitingCopy = memoryStore();
    saveLibraryCopy(waitingCopy, copyOf(EMAIL, LIST, 3));
    const gated = gate();
    const quiet = mount({ store: waitingCopy, script: { "GET /library": [async () => (await gated.opened, libraryAnswer(LIST, 0))] } });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
    expect(quiet.server.count("POST /enrich")).toBe(0);
    expect(quiet.result.current.enrichment).toEqual({ kind: "idle" });
    await act(async () => gated.open());
    await waitFor(() => expect(quiet.result.current.refreshing).toBe(false));
    expect(quiet.server.count("POST /enrich")).toBe(0);

    const busy = mount({ script: { "GET /library": [libraryAnswer(LIST, 3)], "POST /enrich": [enrichPass(3, 0, [A, B, C])] } });
    await waitFor(() => expect(busy.result.current.library?.videos.every((v) => v.enrichment === "found")).toBe(true));
    await waitFor(() => expect(busy.result.current.enrichment).toEqual({ kind: "idle" }));
    expect(busy.server.count("POST /enrich")).toBe(1);
  });
});

describe("8: a failing loop", () => {
  it("stops at the first error with message, done and total, keeps earlier passes, and retry carries on from what waits", async () => {
    const h = mount({
      script: {
        "GET /library": [libraryAnswer(LIST, 3)],
        "POST /enrich": [enrichPass(1, 2, [A]), { status: 503, body: { code: "youtube-unavailable", message: "YouTube's daily limit is used up." } }, enrichPass(2, 0, [B, C])],
      },
    });
    await waitFor(() => expect(h.result.current.enrichment.kind).toBe("failed"));
    expect(h.result.current.enrichment).toEqual({ kind: "failed", message: "YouTube's daily limit is used up.", done: 1, total: 3 });
    expect(h.result.current.library?.videos.map((v) => v.enrichment)).toEqual(["found", undefined, undefined]);
    expect(h.server.count("POST /enrich")).toBe(2);
    act(() => h.result.current.retryEnrichment());
    expect(h.result.current.enrichment).toEqual({ kind: "running", done: 0, total: 2 });
    await waitFor(() => expect(h.result.current.enrichment).toEqual({ kind: "idle" }));
    expect(h.result.current.library?.videos.every((v) => v.enrichment === "found")).toBe(true);
    expect(h.server.count("POST /enrich")).toBe(3);
  });

  it("treats a pass that handled nothing while videos remain as such an error, and does not restart it by refreshing", async () => {
    const h = mount({ script: { "GET /library": [libraryAnswer(LIST, 3)], "POST /enrich": [enrichPass(0, 3, [])] } });
    await waitFor(() => expect(h.result.current.enrichment.kind).toBe("failed"));
    expect(h.result.current.enrichment).toMatchObject({ kind: "failed", done: 0, total: 3 });
    expect((h.result.current.enrichment as { message: string }).message).toMatch(/no progress.*try again later/is);
    await act(() => h.result.current.refresh());
    expect(h.server.count("POST /enrich")).toBe(1);
    expect(h.result.current.enrichment.kind).toBe("failed");
  });

  it("never runs two loops at once: an import during a loop does not start a second, and the one loop covers what it added", async () => {
    const hold = gate();
    const h = mount({
      script: {
        "GET /library": [libraryAnswer(LIST, 3), libraryAnswer(LIST, 0)],
        "POST /import": [{ body: { library: LIST, summary: {}, first: false, awaitingEnrichment: 3 } }],
        "POST /enrich": [async () => (await hold.opened, enrichPass(3, 0, [A, B, C]))],
      },
    });
    await waitFor(() => expect(h.server.count("POST /enrich")).toBe(1));
    await act(async () => void (await h.result.current.receive(payloadOf([{ id: A }]), "tab")));
    expect(h.server.count("POST /enrich")).toBe(1);
    await act(async () => hold.open());
    await waitFor(() => expect(h.result.current.enrichment).toEqual({ kind: "idle" }));
    expect(h.server.count("POST /enrich")).toBe(1);
  });

  it("starts the loop again after one that ended when an import during it left videos waiting", async () => {
    const hold = gate();
    const h = mount({
      script: {
        "GET /library": [libraryAnswer(LIST, 1), libraryAnswer(LIST, 2)],
        "POST /import": [{ body: { library: LIST, summary: {}, first: false, awaitingEnrichment: 2 } }],
        "POST /enrich": [async () => (await hold.opened, enrichPass(1, 0, [A])), enrichPass(2, 0, [B, C])],
      },
    });
    await waitFor(() => expect(h.server.count("POST /enrich")).toBe(1));
    await act(async () => void (await h.result.current.receive(payloadOf([{ id: A }]), "tab")));
    await act(async () => hold.open());
    await waitFor(() => expect(h.server.count("POST /enrich")).toBe(2));
    await waitFor(() => expect(h.result.current.enrichment).toEqual({ kind: "idle" }));
  });
});

describe("9: another tab's write to the copy", () => {
  it("is followed, for its own key and for a null key, and starts no loop here", async () => {
    const h = mount({ script: { "GET /library": [libraryAnswer(LIST, 0)] } });
    await waitFor(() => expect(h.result.current.load.kind).toBe("ready"));
    const theirs = libraryOf([found(A)], { updatedAt: "2026-03-01T00:00:00.000Z" });
    saveLibraryCopy(h.store, copyOf(EMAIL, theirs, 4));
    otherTabWrites(COPY_STORAGE_KEY);
    expect(h.result.current.library).toEqual(theirs);
    expect(h.result.current.awaitingEnrichment).toBe(4);
    expect(h.result.current.enrichment).toEqual({ kind: "idle" });

    const further = libraryOf([found(A), found(B)]);
    saveLibraryCopy(h.store, copyOf(EMAIL, further, 0));
    otherTabWrites(null);
    expect(h.result.current.library).toEqual(further);
    expect(h.server.count("POST /enrich")).toBe(0);
  });

  it("ignores other keys and a copy that is not this account's", async () => {
    const h = mount({ script: { "GET /library": [libraryAnswer(LIST, 0)] } });
    await waitFor(() => expect(h.result.current.load.kind).toBe("ready"));
    saveLibraryCopy(h.store, copyOf(EMAIL, libraryOf([found(A)]), 0));
    otherTabWrites("wlo.session");
    expect(h.result.current.library).toEqual(LIST);
    saveLibraryCopy(h.store, copyOf("someone.else@example.com", libraryOf([found(A)]), 0));
    otherTabWrites(COPY_STORAGE_KEY);
    expect(h.result.current.library).toEqual(LIST);
  });

  it("removes its listener on unmount, and sets no state after it", async () => {
    const remove = vi.spyOn(window, "removeEventListener");
    const pass = gate();
    const h = mount({ script: { "GET /library": [async () => (await pass.opened, libraryAnswer(LIST, 0))] } });
    h.unmount();
    expect(remove.mock.calls.some(([type]) => type === "storage")).toBe(true);
    remove.mockRestore();
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await act(async () => {
      pass.open();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
    expect(h.store.getItem(COPY_STORAGE_KEY)).toBeNull();
  });
});

describe("10: the session token", () => {
  it("is in the request header only: not in the copy, the result, an outcome or an error message", async () => {
    const h = mount({
      script: {
        "GET /library": [libraryAnswer(LIST, 1)],
        "POST /enrich": [{ status: 503, body: { code: "youtube-unavailable", message: "YouTube could not be reached." } }],
        "POST /import": ["network-error"],
      },
    });
    await waitFor(() => expect(h.result.current.enrichment.kind).toBe("failed"));
    let outcome: SyncOutcome | undefined;
    await act(async () => {
      outcome = await h.result.current.receive(payloadOf([{ id: A }]), "tab");
    });
    const { receive, receiveText, fetchLog, refresh, retryEnrichment, mark, ...state } = h.result.current;
    expect(JSON.stringify([state, outcome, h.store.getItem(COPY_STORAGE_KEY)])).not.toContain(TOKEN);
    expect(h.server.calls.every((call) => call.auth === `Bearer ${TOKEN}`)).toBe(true);
    expect(h.store.getItem(COPY_STORAGE_KEY)).not.toBeNull();
  });

  it("is also kept out of a mark's outcome and of the request body", async () => {
    const h = mount({ script: { "GET /library": [libraryAnswer(LIST, 0)], [patchKey(A)]: [{ body: raw(A) }] } });
    await waitFor(() => expect(h.result.current.library).toEqual(LIST));
    const outcome = await act(() => h.result.current.mark(A, { watched: true }));
    expect(JSON.stringify([outcome, h.server.calls.map((call) => call.body)])).not.toContain(TOKEN);
  });
});

// Marking a video: the page changes at once, and the Worker's answer settles it. Each test holds the PATCH open with
// a gate where the point is what happens in between.
const patchKey = (id: string): Key => `PATCH /video/${id}`;
const watchedVideo = (id: string, over = {}) => storedVideo(id, { watched: true, ...over });
const refused: Answer = { status: 404, body: { code: "not-found", message: "That video is not on your list." } };

/** Starts a mark and hands back its outcome promise, with the page's state flushed. */
function startMark(h: { result: { current: SyncedLibrary } }, id: string, patch: Parameters<SyncedLibrary["mark"]>[1]): Promise<MarkOutcome> {
  let outcome: Promise<MarkOutcome> | undefined;
  act(() => {
    outcome = h.result.current.mark(id, patch);
  });
  return outcome as Promise<MarkOutcome>;
}

const shownOf = (h: { result: { current: SyncedLibrary } }, id: string) => h.result.current.library?.videos.find((video) => video.id === id);
const copyOfVideo = (store: ReturnType<typeof memoryStore>, id: string) => loadLibraryCopy(store, EMAIL)?.library?.videos.find((video) => video.id === id);
const settle = (ms = 20) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));

describe("11: marking a video, in flight", () => {
  it("shows the mark and saves it in the copy before the Worker answers, then swaps in the Worker's video", async () => {
    const hold = gate();
    const answer = watchedVideo(A, { enrichment: "found", viewCount: 5 });
    const h = mount({ script: { "GET /library": [libraryAnswer(LIST, 0)], [patchKey(A)]: [async () => (await hold.opened, { body: answer })] } });
    await waitFor(() => expect(h.result.current.library).toEqual(LIST));
    const outcome = startMark(h, A, { watched: true });
    expect(shownOf(h, A)?.watched).toBe(true);
    expect(shownOf(h, B)?.watched).toBe(false);
    expect(copyOfVideo(h.store, A)?.watched).toBe(true);
    await waitFor(() => expect(h.server.count(patchKey(A))).toBe(1));
    await act(async () => hold.open());
    expect(await outcome).toEqual({ ok: true, video: answer });
    expect(shownOf(h, A)).toEqual(answer);
    expect(h.result.current.library?.videos.map((v) => v.id)).toEqual([A, B, C]);
    expect(copyOfVideo(h.store, A)).toEqual(answer);
    expect(h.server.calls.find((call) => call.key === patchKey(A))).toMatchObject({ body: { watched: true }, auth: `Bearer ${TOKEN}` });
  });

  it("puts only the fields the mark set back when the Worker refuses, saves that, and says why", async () => {
    const hold = gate();
    const store = memoryStore();
    saveLibraryCopy(store, copyOf(EMAIL, libraryOf([storedVideo(A, { hidden: true }), raw(B)]), 0));
    const h = mount({ store, script: { "GET /library": [libraryAnswer(libraryOf([storedVideo(A, { hidden: true }), raw(B)]), 0)], [patchKey(A)]: [async () => (await hold.opened, refused)] } });
    await waitFor(() => expect(h.result.current.refreshing).toBe(false));
    const outcome = startMark(h, A, { watched: true });
    expect(shownOf(h, A)).toMatchObject({ watched: true, hidden: true });
    await act(async () => hold.open());
    expect(await outcome).toEqual({ ok: false, message: "That video is not on your list." });
    expect(shownOf(h, A)).toMatchObject({ watched: false, hidden: true });
    expect(copyOfVideo(store, A)).toMatchObject({ watched: false, hidden: true });
    expect(h.onUnauthenticated).not.toHaveBeenCalled();
  });

  it("goes back the same way when the Worker cannot be reached", async () => {
    const h = mount({ script: { "GET /library": [libraryAnswer(LIST, 0)], [patchKey(A)]: ["network-error" as const] } });
    await waitFor(() => expect(h.result.current.library).toEqual(LIST));
    const outcome = await act(() => h.result.current.mark(A, { hidden: true }));
    expect(outcome).toEqual({ ok: false, message: "Could not reach the server. Check your connection and try again." });
    expect(h.result.current.library).toEqual(LIST);
    expect(copyOfVideo(h.store, A)?.hidden).toBe(false);
  });

  it("answers unauthenticated the usual way: copy cleared, the page told once, outcome not ok", async () => {
    const hold = gate();
    const h = mount({ script: { "GET /library": [libraryAnswer(LIST, 0)], [patchKey(A)]: [async () => (await hold.opened, unauthenticated)] } });
    await waitFor(() => expect(h.result.current.library).toEqual(LIST));
    const outcome = startMark(h, A, { watched: true });
    await act(async () => hold.open());
    expect(await outcome).toEqual({ ok: false, message: "Sign in again." });
    expect(h.onUnauthenticated).toHaveBeenCalledTimes(1);
    expect(h.store.getItem(COPY_STORAGE_KEY)).toBeNull();
    expect(h.result.current).toMatchObject({ library: null, load: { kind: "signed-out" } });
  });
});

describe("12: a mark survives the list being replaced while it is in flight", () => {
  const setup = (extra: Partial<Record<Key, Step[]>>, hold: ReturnType<typeof gate>, answer = watchedVideo(A, { enrichment: "found", viewCount: 5 })) =>
    mount({ script: { [patchKey(A)]: [async () => (await hold.opened, { body: answer })], ...extra } });

  it("a refresh that answers with the old value", async () => {
    const hold = gate();
    const fresh = libraryOf([raw(A), raw(B), raw(C), raw("ddddddddddd")], { updatedAt: "2026-04-01T00:00:00.000Z" });
    const h = setup({ "GET /library": [libraryAnswer(LIST, 0), libraryAnswer(fresh, 0)] }, hold);
    await waitFor(() => expect(h.result.current.library).toEqual(LIST));
    const outcome = startMark(h, A, { watched: true });
    await act(() => h.result.current.refresh());
    expect(h.result.current.library?.videos).toHaveLength(4);
    expect(shownOf(h, A)?.watched).toBe(true);
    expect(copyOfVideo(h.store, A)?.watched).toBe(true);
    await act(async () => hold.open());
    expect((await outcome).ok).toBe(true);
    expect(shownOf(h, A)?.watched).toBe(true);
    expect(h.result.current.library?.videos).toHaveLength(4);
  });

  it("an import that answers with the old value", async () => {
    const hold = gate();
    const imported = libraryOf([raw(A), raw(B), raw(C), raw("ddddddddddd")]);
    const h = setup({ "GET /library": [libraryAnswer(LIST, 0)], "POST /import": [{ body: { library: imported, summary: {}, first: false, awaitingEnrichment: 0 } }] }, hold);
    await waitFor(() => expect(h.result.current.library).toEqual(LIST));
    const outcome = startMark(h, A, { hidden: true });
    await act(async () => void (await h.result.current.receive(payloadOf([{ id: A }]), "tab")));
    expect(h.result.current.library?.videos).toHaveLength(4);
    expect(shownOf(h, A)?.hidden).toBe(true);
    await act(async () => hold.open());
    expect((await outcome).ok).toBe(true);
  });

  it("an enrichment pass, and the enrichment it brought is still there when the Worker's video is swapped in", async () => {
    const hold = gate();
    const pass = gate();
    const h = setup({ "GET /library": [libraryAnswer(LIST, 3)], "POST /enrich": [async () => (await pass.opened, enrichPass(3, 0, [A, B, C]))] }, hold);
    await waitFor(() => expect(h.server.count("POST /enrich")).toBe(1));
    const outcome = startMark(h, A, { watched: true });
    await act(async () => pass.open());
    await waitFor(() => expect(h.result.current.enrichment).toEqual({ kind: "idle" }));
    expect(shownOf(h, A)).toMatchObject({ watched: true, enrichment: "found", viewCount: 5 });
    expect(shownOf(h, B)?.enrichment).toBe("found");
    await act(async () => hold.open());
    expect((await outcome).ok).toBe(true);
    expect(shownOf(h, A)).toMatchObject({ watched: true, enrichment: "found", viewCount: 5 });
    expect(copyOfVideo(h.store, A)).toMatchObject({ watched: true, enrichment: "found" });
  });

  it("another tab's copy", async () => {
    const hold = gate();
    const h = setup({ "GET /library": [libraryAnswer(LIST, 0)] }, hold);
    await waitFor(() => expect(h.result.current.library).toEqual(LIST));
    const outcome = startMark(h, A, { watched: true });
    saveLibraryCopy(h.store, copyOf(EMAIL, libraryOf([raw(A), raw(B)]), 0));
    otherTabWrites(COPY_STORAGE_KEY);
    expect(h.result.current.library?.videos).toHaveLength(2);
    expect(shownOf(h, A)?.watched).toBe(true);
    await act(async () => hold.open());
    await outcome;
  });

  it("drops a refresh that was already on its way when the Worker answered the mark, so it cannot undo it", async () => {
    const hold = gate();
    const slow = gate();
    const h = setup({ "GET /library": [libraryAnswer(LIST, 0), async () => (await slow.opened, libraryAnswer(LIST, 0))] }, hold, watchedVideo(A));
    await waitFor(() => expect(h.result.current.library).toEqual(LIST));
    const outcome = startMark(h, A, { watched: true });
    const refreshed = h.result.current.refresh();
    await waitFor(() => expect(h.server.count("GET /library")).toBe(2));
    await act(async () => hold.open());
    await outcome;
    await act(async () => slow.open());
    await act(async () => refreshed);
    expect(shownOf(h, A)?.watched).toBe(true);
    expect(h.result.current.refreshing).toBe(false);
  });
});

describe("13: several marks together", () => {
  it("two marks on different videos are both sent at once and both land", async () => {
    const holdA = gate();
    const holdB = gate();
    const h = mount({
      script: {
        "GET /library": [libraryAnswer(LIST, 0)],
        [patchKey(A)]: [async () => (await holdA.opened, { body: watchedVideo(A) })],
        [patchKey(B)]: [async () => (await holdB.opened, { body: storedVideo(B, { hidden: true }) })],
      },
    });
    await waitFor(() => expect(h.result.current.library).toEqual(LIST));
    const first = startMark(h, A, { watched: true });
    const second = startMark(h, B, { hidden: true });
    await waitFor(() => expect(h.server.count(patchKey(A)) + h.server.count(patchKey(B))).toBe(2));
    expect(shownOf(h, A)?.watched).toBe(true);
    expect(shownOf(h, B)?.hidden).toBe(true);
    await act(async () => holdB.open());
    await second;
    expect(shownOf(h, A)?.watched).toBe(true);
    await act(async () => holdA.open());
    await first;
    expect(shownOf(h, A)).toMatchObject({ watched: true, hidden: false });
    expect(shownOf(h, B)).toMatchObject({ watched: false, hidden: true });
    expect(loadLibraryCopy(h.store, EMAIL)?.library?.videos.map((v) => [v.watched, v.hidden])).toEqual([[true, false], [false, true], [false, false]]);
  });

  it("two marks on one video go out one after the other and end in the last click's state, even when the first answer arrives while the second waits", async () => {
    const hold1 = gate();
    const hold2 = gate();
    const h = mount({
      script: {
        "GET /library": [libraryAnswer(LIST, 0)],
        [patchKey(A)]: [async () => (await hold1.opened, { body: watchedVideo(A) }), async () => (await hold2.opened, { body: storedVideo(A) })],
      },
    });
    await waitFor(() => expect(h.result.current.library).toEqual(LIST));
    const first = startMark(h, A, { watched: true });
    const second = startMark(h, A, { watched: false });
    await settle();
    expect(h.server.count(patchKey(A))).toBe(1);
    expect(shownOf(h, A)?.watched).toBe(false);
    await act(async () => hold1.open());
    await first;
    expect(shownOf(h, A)?.watched).toBe(false);
    await waitFor(() => expect(h.server.count(patchKey(A))).toBe(2));
    await act(async () => hold2.open());
    await second;
    expect(shownOf(h, A)?.watched).toBe(false);
    expect(h.server.calls.filter((call) => call.key === patchKey(A)).map((call) => call.body)).toEqual([{ watched: true }, { watched: false }]);
  });

  it("when the first of two marks on one video is refused, its field goes back and the second one's stays", async () => {
    const hold1 = gate();
    const hold2 = gate();
    const h = mount({
      script: {
        "GET /library": [libraryAnswer(LIST, 0)],
        [patchKey(A)]: [async () => (await hold1.opened, refused), async () => (await hold2.opened, { body: storedVideo(A, { hidden: true }) })],
      },
    });
    await waitFor(() => expect(h.result.current.library).toEqual(LIST));
    const first = startMark(h, A, { watched: true });
    const second = startMark(h, A, { hidden: true });
    expect(shownOf(h, A)).toMatchObject({ watched: true, hidden: true });
    await act(async () => hold1.open());
    expect((await first).ok).toBe(false);
    expect(shownOf(h, A)).toMatchObject({ watched: false, hidden: true });
    await waitFor(() => expect(h.server.count(patchKey(A))).toBe(2));
    await act(async () => hold2.open());
    expect((await second).ok).toBe(true);
    expect(shownOf(h, A)).toMatchObject({ watched: false, hidden: true });
  });

  it("a second mark on a video whose first one is refused and which is itself refused ends where the Worker said it was", async () => {
    const h = mount({ script: { "GET /library": [libraryAnswer(LIST, 0)], [patchKey(A)]: [refused] } });
    await waitFor(() => expect(h.result.current.library).toEqual(LIST));
    const both = await act(async () => Promise.all([h.result.current.mark(A, { watched: true }), h.result.current.mark(A, { watched: false })]));
    expect(both.map((outcome) => outcome.ok)).toEqual([false, false]);
    expect(h.result.current.library).toEqual(LIST);
  });
});

describe("14: a mark that cannot be made", () => {
  it("makes no request signed out, for an id not on the list, or for a patch that sets nothing", async () => {
    const out = mount({ session: null, script: {} });
    expect(await out.result.current.mark(A, { watched: true })).toMatchObject({ ok: false });
    expect(out.server.calls).toHaveLength(0);

    const h = mount({ script: { "GET /library": [libraryAnswer(LIST, 0)] } });
    await waitFor(() => expect(h.result.current.library).toEqual(LIST));
    const missing = await act(() => h.result.current.mark("zzzzzzzzzzz", { watched: true }));
    const nothing = await act(() => h.result.current.mark(A, {}));
    expect(missing.ok).toBe(false);
    expect(nothing.ok).toBe(false);
    expect(missing.ok === false && missing.message).toMatch(/not on your list/);
    expect(h.server.calls.map((call) => call.key)).toEqual(["GET /library"]);
    expect(h.result.current.library).toEqual(LIST);

    const empty = mount({ script: { "GET /library": [libraryAnswer(undefined, 0)] } });
    await waitFor(() => expect(empty.result.current.load.kind).toBe("ready"));
    expect((await act(() => empty.result.current.mark(A, { watched: true }))).ok).toBe(false);
    expect(empty.server.count(patchKey(A))).toBe(0);
  });

  it("sets nothing after unmount or sign-out, and a waiting second mark is never sent", async () => {
    const hold = gate();
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const h = mount({ script: { "GET /library": [libraryAnswer(LIST, 0)], [patchKey(A)]: [async () => (await hold.opened, { body: watchedVideo(A) })] } });
    await waitFor(() => expect(h.result.current.library).toEqual(LIST));
    const first = startMark(h, A, { watched: true });
    const second = startMark(h, A, { hidden: true });
    await waitFor(() => expect(h.server.count(patchKey(A))).toBe(1));
    h.rerender({ session: null });
    expect(h.store.getItem(COPY_STORAGE_KEY)).toBeNull();
    await act(async () => hold.open());
    expect((await first).ok).toBe(false);
    expect((await second).ok).toBe(false);
    expect(h.server.count(patchKey(A))).toBe(1);
    expect(h.store.getItem(COPY_STORAGE_KEY)).toBeNull();
    expect(h.result.current.library).toBeNull();
    expect(h.onUnauthenticated).not.toHaveBeenCalled();

    const gone = gate();
    const u = mount({ script: { "GET /library": [libraryAnswer(LIST, 0)], [patchKey(B)]: [async () => (await gone.opened, { body: watchedVideo(B) })] } });
    await waitFor(() => expect(u.result.current.library).toEqual(LIST));
    const outcome = startMark(u, B, { watched: true });
    const before = u.store.getItem(COPY_STORAGE_KEY);
    u.unmount();
    await act(async () => gone.open());
    expect((await outcome).ok).toBe(false);
    expect(u.store.getItem(COPY_STORAGE_KEY)).toBe(before);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});

describe("15: a mark and the enrichment loop", () => {
  it("does not start, stop or disturb the loop, and leaves awaitingEnrichment as it was", async () => {
    const pass = gate();
    const hold = gate();
    const h = mount({
      script: {
        "GET /library": [libraryAnswer(LIST, 3)],
        "POST /enrich": [async () => (await pass.opened, enrichPass(1, 2, [A])), { body: { handled: 2, remaining: 0, videos: [watchedVideo(B, { enrichment: "found", viewCount: 5 }), found(C)] } }],
        [patchKey(B)]: [async () => (await hold.opened, { body: watchedVideo(B) })],
      },
    });
    await waitFor(() => expect(h.server.count("POST /enrich")).toBe(1));
    expect(h.result.current.enrichment).toEqual({ kind: "running", done: 0, total: 3 });
    const outcome = startMark(h, B, { watched: true });
    expect(h.result.current.enrichment).toEqual({ kind: "running", done: 0, total: 3 });
    expect(h.result.current.awaitingEnrichment).toBe(3);
    await act(async () => hold.open());
    await outcome;
    expect(h.result.current.enrichment).toEqual({ kind: "running", done: 0, total: 3 });
    expect(h.result.current.awaitingEnrichment).toBe(3);
    expect(h.server.count("POST /enrich")).toBe(1);
    await act(async () => pass.open());
    await waitFor(() => expect(h.result.current.enrichment).toEqual({ kind: "idle" }));
    expect(h.server.count("POST /enrich")).toBe(2);
    expect(shownOf(h, B)).toMatchObject({ watched: true, enrichment: "found" });
  });

  it("starts no loop when nothing waits, and keeps the count of what does", async () => {
    const store = memoryStore();
    saveLibraryCopy(store, copyOf(EMAIL, LIST, 2));
    const h = mount({ store, script: { "GET /library": [libraryAnswer(LIST, 0)], [patchKey(A)]: [{ body: watchedVideo(A) }] } });
    await waitFor(() => expect(h.result.current.refreshing).toBe(false));
    await act(() => h.result.current.mark(A, { watched: true }));
    expect(h.server.count("POST /enrich")).toBe(0);
    expect(h.result.current.enrichment).toEqual({ kind: "idle" });
    expect(loadLibraryCopy(store, EMAIL)?.awaitingEnrichment).toBe(0);
  });
});
