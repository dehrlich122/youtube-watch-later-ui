// The list for the page against a scripted Worker and a memory store. The criteria are those of M3-5a (one group each).
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { libraryOf, payloadOf, storedVideo } from "./importTestBuilders";
import { COPY_STORAGE_KEY, copyOf, loadLibraryCopy, saveLibraryCopy } from "./libraryCopy";
import { memoryStore } from "./storage";
import { type SyncedLibrary, type SyncOutcome, type SyncSession, useSyncedLibrary } from "./useSyncedLibrary";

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

type Key = "GET /library" | "POST /import" | "POST /enrich" | "GET /log";
type Answer = { status?: number; body: unknown } | "network-error";
type Step = Answer | (() => Promise<Answer>);

const unauthenticated: Answer = { status: 401, body: { code: "unauthenticated", message: "Sign in again." } };
const enrichPass = (handled: number, remaining: number, ids: string[]): Answer => ({ body: { handled, remaining, videos: ids.map(found) } });

/** A gate a test opens when it wants an answer to arrive. */
function gate() {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { opened, open };
}

/** A fake Worker: each route answers its steps in turn (the last repeats), and every request is noted. */
function worker(script: Partial<Record<Key, Step[]>>) {
  const calls: Array<{ key: string; body: unknown; auth: string | null }> = [];
  const used: Record<string, number> = {};
  const fake = (async (url: string, init: RequestInit) => {
    const key = `${init.method} ${new URL(url).pathname}`;
    const headers = init.headers as Record<string, string>;
    calls.push({ key, body: init.body === undefined ? undefined : JSON.parse(init.body as string), auth: headers.Authorization ?? null });
    const steps = script[key as Key] ?? [{ status: 404, body: { code: "not-found", message: "No such route." } }];
    const step = steps[Math.min(used[key] ?? 0, steps.length - 1)];
    used[key] = (used[key] ?? 0) + 1;
    const answer = typeof step === "function" ? await step() : step;
    if (answer === "network-error") throw new TypeError("failed");
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });
  }) as unknown as typeof fetch;
  return { fake, calls, count: (key: Key) => calls.filter((call) => call.key === key).length };
}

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
    const { receive, receiveText, fetchLog, refresh, retryEnrichment, ...state } = h.result.current;
    expect(JSON.stringify([state, outcome, h.store.getItem(COPY_STORAGE_KEY)])).not.toContain(TOKEN);
    expect(h.server.calls.every((call) => call.auth === `Bearer ${TOKEN}`)).toBe(true);
    expect(h.store.getItem(COPY_STORAGE_KEY)).not.toBeNull();
  });
});
