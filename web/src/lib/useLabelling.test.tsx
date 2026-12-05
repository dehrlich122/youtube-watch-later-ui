// The labelling loop inside the synced list (M4-4), against a scripted Worker, a memory store and a fake clock: no test waits.
import { act, renderHook, waitFor } from "@testing-library/react";
import { type ClassifyNext, LABELS_VERSION, type Video } from "shared";
import { describe, expect, it, vi } from "vitest";
import { gate, libraryOf, payloadOf, storedVideo, type WorkerAnswer, type WorkerKey, type WorkerStep, worker } from "./importTestBuilders";
import { COPY_STORAGE_KEY, loadLibraryCopy } from "./libraryCopy";
import { memoryStore } from "./storage";
import { type LabellingState, type SyncedLibrary, type SyncSession, useSyncedLibrary } from "./useSyncedLibrary";

const BASE = "https://worker.example.com";
const SESSION: SyncSession = { email: "reader@example.com", token: "tok-secret-1" };
const IDS = ["aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc", "ddddddddddd"];

const raw = (id: string) => storedVideo(id);
const found = (id: string) => storedVideo(id, { enrichment: "found", viewCount: 5 });
const labelled = (id: string): Video => storedVideo(id, { enrichment: "found", viewCount: 5, classification: "done", labelsVersion: LABELS_VERSION, genre: "History" });
const LIST = libraryOf(IDS.map(found));

const listAnswer = (library: unknown, awaitingEnrichment = 0): WorkerAnswer => ({ body: { library, awaitingEnrichment, awaitingClassification: 0 } });
const next = (n: ClassifyNext, handled: number, remaining: number, ids: string[]): WorkerAnswer => ({ body: { handled, remaining, videos: ids.map(labelled), next: n } });
const more = (ids: string[], remaining: number) => next({ action: "more" }, ids.length, remaining, ids);
const finished = (ids: string[] = []) => next({ action: "finished" }, ids.length, 0, ids);
const retry = (afterSeconds: number, reason: "busy" | "minute-limit" = "busy") => next({ action: "retry", reason, afterSeconds }, 0, 4, []);
const enrichAnswer = (ids: string[], remaining: number): WorkerAnswer => ({ body: { handled: ids.length, remaining, videos: ids.map(found), awaitingClassification: 0 } });

/** Fake time and a fake sleep that moves it, optionally holding until a gate opens. */
function fakeClock() {
  const clock = {
    t: 5_000_000,
    sleeps: [] as number[],
    hold: null as Promise<void> | null,
    sleep: async (ms: number) => {
      clock.sleeps.push(ms);
      clock.t += ms;
      // A real turn of the event loop, so the page has drawn the last pass before the next goes out.
      await new Promise((resolve) => setTimeout(resolve, 2));
      if (clock.hold) await clock.hold;
    },
    now: () => clock.t,
  };
  return clock;
}

/** Wraps the script's `POST /classify` answers so each call notes its time and whether another was open. */
function classifyScript(clock: ReturnType<typeof fakeClock>, answers: WorkerStep[]) {
  const starts: number[] = [];
  let open = 0;
  const seen = { mostOpen: 0 };
  const steps: WorkerStep[] = answers.map((answer) => async () => {
    starts.push(clock.t);
    seen.mostOpen = Math.max(seen.mostOpen, ++open);
    try {
      return typeof answer === "function" ? await answer() : answer;
    } finally {
      open--;
    }
  });
  return { steps, starts, seen };
}

function mount(script: Partial<Record<WorkerKey, WorkerStep[]>>, clock = fakeClock()) {
  const store = memoryStore();
  const server = worker(script);
  const onUnauthenticated = vi.fn();
  const renders: SyncedLibrary[] = [];
  const view = renderHook(
    ({ session }: { session: SyncSession | null }) => {
      const value = useSyncedLibrary({ store, baseUrl: BASE, session, fetchFn: server.fake, clock, onUnauthenticated });
      renders.push(value);
      return value;
    },
    { initialProps: { session: SESSION as SyncSession | null } },
  );
  return { store, server, clock, renders, ...view };
}

const labelStates = (renders: SyncedLibrary[]): LabellingState[] => {
  const states: LabellingState[] = [];
  for (const { labelling } of renders) if (JSON.stringify(states.at(-1)) !== JSON.stringify(labelling)) states.push(labelling);
  return states;
};
/** Waits until labelling has made its first call, and then until it is over (the state is idle before it starts, so waiting for idle alone proves nothing). */
async function ended(h: { server: { count: (key: WorkerKey) => number }; result: { current: SyncedLibrary } }) {
  await waitFor(() => expect(h.server.count("POST /classify")).toBeGreaterThan(0));
  await waitFor(() => expect(h.result.current.labelling.kind).not.toBe("running"));
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
const genres = (library: SyncedLibrary["library"]) => library?.videos.map((v) => v.genre !== undefined);

describe("when the loop starts", () => {
  it("on opening with nothing to enrich and videos waiting for labels", async () => {
    const c = classifyScript(fakeClock(), [finished(IDS)]);
    const h = mount({ "GET /library": [listAnswer(LIST)], "POST /classify": c.steps });
    await waitFor(() => expect(h.server.count("POST /classify")).toBe(1));
    await ended(h);
    expect(genres(h.result.current.library)).toEqual([true, true, true, true]);
  });

  it("sends no POST /classify when nothing waits (labelled, unavailable, not found, or not yet enriched)", async () => {
    const list = libraryOf([labelled(IDS[0]), storedVideo(IDS[1], { enrichment: "found", unavailable: true }), storedVideo(IDS[2], { enrichment: "not-found" }), raw(IDS[3])]);
    const h = mount({ "GET /library": [listAnswer(list)], "POST /classify": [finished()] });
    await waitFor(() => expect(h.result.current.load.kind).toBe("ready"));
    await act(settle);
    expect(h.server.count("POST /classify")).toBe(0);
    expect(h.result.current.labelling).toEqual({ kind: "idle" });
  });

  it("after enrichment ends, and not before", async () => {
    const pass = gate();
    const c = classifyScript(fakeClock(), [finished(IDS)]);
    const rawList = libraryOf(IDS.map(raw));
    const h = mount({
      "GET /library": [listAnswer(rawList, 4)],
      "POST /enrich": [async () => (await pass.opened, enrichAnswer(IDS.slice(0, 2), 2)), enrichAnswer(IDS.slice(2), 0)],
      "POST /classify": c.steps,
    });
    await waitFor(() => expect(h.server.count("POST /enrich")).toBe(1));
    await act(settle);
    expect(h.server.count("POST /classify")).toBe(0);
    await act(async () => pass.open());
    await waitFor(() => expect(h.server.count("POST /classify")).toBe(1));
    expect(h.server.calls.map((call) => call.key)).toEqual(["GET /library", "POST /enrich", "POST /enrich", "POST /classify"]);
    await waitFor(() => expect(h.result.current.enrichment.kind).toBe("idle"));
  });
});

describe("the passes", () => {
  it("three more then finished: four calls, one at a time, 5 s apart, the list gains labels each time, the line goes at the end", async () => {
    const clock = fakeClock();
    const c = classifyScript(clock, [more([IDS[0]], 3), more([IDS[1]], 2), more([IDS[2]], 1), finished([IDS[3]])]);
    const h = mount({ "GET /library": [listAnswer(LIST)], "POST /classify": c.steps }, clock);
    await ended(h);
    await waitFor(() => expect(c.starts).toHaveLength(4));
    expect(c.seen.mostOpen).toBe(1);
    for (let i = 1; i < 4; i++) expect(c.starts[i] - c.starts[i - 1]).toBeGreaterThanOrEqual(5000);
    expect(labelStates(h.renders).filter((s) => s.kind !== "idle")).toEqual([
      { kind: "running", done: 1, total: 4 },
      { kind: "running", done: 2, total: 4 },
      { kind: "running", done: 3, total: 4 },
    ]);
    expect(genres(h.result.current.library)).toEqual([true, true, true, true]);
    expect(loadLibraryCopy(h.store, SESSION.email)?.library?.videos.every((v) => v.classification === "done")).toBe(true);
  });

  it("a part-labelled list picked up later starts at its real count", async () => {
    const list = libraryOf([labelled(IDS[0]), labelled(IDS[1]), found(IDS[2]), found(IDS[3])]);
    const hold = gate();
    const c = classifyScript(fakeClock(), [async () => (await hold.opened, finished([IDS[2], IDS[3]]))]);
    const h = mount({ "GET /library": [listAnswer(list)], "POST /classify": c.steps });
    await waitFor(() => expect(h.result.current.labelling).toEqual({ kind: "running", done: 2, total: 4 }));
    await act(async () => hold.open());
    await ended(h);
    expect(labelStates(h.renders)).not.toContainEqual({ kind: "running", done: 0, total: 2 });
  });

  it("a retry waits the seconds it names before the next call", async () => {
    const clock = fakeClock();
    const c = classifyScript(clock, [retry(30), finished(IDS)]);
    const h = mount({ "GET /library": [listAnswer(LIST)], "POST /classify": c.steps }, clock);
    await ended(h);
    expect(clock.sleeps).toEqual([30_000]);
    expect(c.starts[1] - c.starts[0]).toBe(30_000);
  });

  it("three retries in a row pause it with its notice, and Try again starts it again", async () => {
    const clock = fakeClock();
    const c = classifyScript(clock, [retry(30), retry(60, "minute-limit"), retry(30), finished(IDS)]);
    const h = mount({ "GET /library": [listAnswer(LIST)], "POST /classify": c.steps }, clock);
    await waitFor(() => expect(h.result.current.labelling).toEqual({ kind: "paused" }));
    expect(c.starts).toHaveLength(3);
    await act(settle);
    expect(c.starts).toHaveLength(3);
    act(() => h.result.current.retryLabelling());
    await ended(h);
    expect(c.starts).toHaveLength(4);
    expect(genres(h.result.current.library)).toEqual([true, true, true, true]);
  });

  it("retry, more, retry, retry, more does not pause", async () => {
    const clock = fakeClock();
    const c = classifyScript(clock, [retry(30), more([IDS[0]], 3), retry(30), retry(30), more([IDS[1]], 2), finished([IDS[2], IDS[3]])]);
    const h = mount({ "GET /library": [listAnswer(LIST)], "POST /classify": c.steps }, clock);
    await ended(h);
    expect(c.starts).toHaveLength(6);
    expect(labelStates(h.renders).some((s) => s.kind === "paused")).toBe(false);
  });

  it("the daily limit stops it with its own state, not a failure", async () => {
    const c = classifyScript(fakeClock(), [next({ action: "daily-limit" }, 0, 4, [])]);
    const h = mount({ "GET /library": [listAnswer(LIST)], "POST /classify": c.steps });
    await waitFor(() => expect(h.result.current.labelling).toEqual({ kind: "daily-limit" }));
    await act(settle);
    expect(c.starts).toHaveLength(1);
  });

  it("an error answer stops it with the message, and Try again asks again", async () => {
    const error: WorkerAnswer = { status: 503, body: { code: "labelling-unavailable", message: "The labelling service is not available right now." } };
    const clock = fakeClock();
    const c = classifyScript(clock, [error, finished(IDS)]);
    const h = mount({ "GET /library": [listAnswer(LIST)], "POST /classify": c.steps }, clock);
    await waitFor(() => expect(h.result.current.labelling).toEqual({ kind: "failed", message: "The labelling service is not available right now." }));
    act(() => h.result.current.retryLabelling());
    await ended(h);
  });

  it("a rejected fetch stops it with the could-not-reach message", async () => {
    const h = mount({ "GET /library": [listAnswer(LIST)], "POST /classify": ["network-error"] });
    await waitFor(() => expect(h.result.current.labelling.kind).toBe("failed"));
    expect(h.result.current.labelling).toMatchObject({ message: expect.stringContaining("Could not reach the server") });
  });

  it("a more that handled nothing and changed nothing stops it as a failure; one that brought videos back goes on", async () => {
    const stuck = mount({ "GET /library": [listAnswer(LIST)], "POST /classify": [next({ action: "more" }, 0, 4, [])] });
    await waitFor(() => expect(stuck.result.current.labelling.kind).toBe("failed"));
    expect(stuck.server.count("POST /classify")).toBe(1);

    const c = classifyScript(fakeClock(), [next({ action: "more" }, 0, 2, [IDS[0], IDS[1]]), finished([IDS[2], IDS[3]])]);
    const other = mount({ "GET /library": [listAnswer(LIST)], "POST /classify": c.steps });
    await ended(other);
    expect(c.starts).toHaveLength(2);
    expect(genres(other.result.current.library)).toEqual([true, true, true, true]);
  });

  it("finished ends it even though the list still has waiting videos (no second call)", async () => {
    const h = mount({ "GET /library": [listAnswer(LIST)], "POST /classify": [finished()] });
    await ended(h);
    await act(settle);
    expect(h.server.count("POST /classify")).toBe(1);
    expect(genres(h.result.current.library)).toEqual([false, false, false, false]);
  });
});

describe("alongside everything else", () => {
  it("an import during labelling that needs no details starts no second loop", async () => {
    const hold = gate();
    const clock = fakeClock();
    const c = classifyScript(clock, [async () => (await hold.opened, more([IDS[0]], 3)), finished(IDS.slice(1))]);
    const imported: WorkerAnswer = { body: { library: LIST, summary: { added: 1 }, first: false, awaitingEnrichment: 0, awaitingClassification: 4 } };
    const h = mount({ "GET /library": [listAnswer(LIST)], "POST /import": [imported], "POST /classify": c.steps }, clock);
    await waitFor(() => expect(c.starts).toHaveLength(1));
    await act(async () => void (await h.result.current.receive(payloadOf([{ id: IDS[0] }]), "tab")));
    await act(settle);
    expect(c.starts).toHaveLength(1);
    await act(async () => hold.open());
    await ended(h);
    expect(c.starts).toHaveLength(2);
    expect(c.seen.mostOpen).toBe(1);
  });

  it("an import during labelling that needs details: the pass in flight is kept, details go first, then labelling goes on", async () => {
    const hold = gate();
    const clock = fakeClock();
    const c = classifyScript(clock, [async () => (await hold.opened, more([IDS[0]], 3)), finished(IDS.slice(1))]);
    const bigger = libraryOf([...LIST.videos, raw("eeeeeeeeeee")]);
    const imported: WorkerAnswer = { body: { library: bigger, summary: { added: 1 }, first: false, awaitingEnrichment: 1, awaitingClassification: 4 } };
    const h = mount({ "GET /library": [listAnswer(LIST)], "POST /import": [imported], "POST /enrich": [enrichAnswer(["eeeeeeeeeee"], 0)], "POST /classify": c.steps }, clock);
    await waitFor(() => expect(c.starts).toHaveLength(1));
    await act(async () => void (await h.result.current.receive(payloadOf([{ id: "eeeeeeeeeee" }]), "tab")));
    await act(settle);
    expect(h.server.count("POST /enrich")).toBe(0);
    await act(async () => hold.open());
    await waitFor(() => expect(h.server.count("POST /enrich")).toBe(1));
    await waitFor(() => expect(h.server.count("POST /classify")).toBe(2));
    const keys = h.server.calls.map((call) => call.key);
    expect(keys.indexOf("POST /enrich")).toBeGreaterThan(keys.indexOf("POST /classify"));
    expect(keys.lastIndexOf("POST /classify")).toBeGreaterThan(keys.indexOf("POST /enrich"));
    expect(c.seen.mostOpen).toBe(1);
  });

  it("signing out during a pass: nothing of it lands afterwards and no further call is made", async () => {
    const hold = gate();
    const c = classifyScript(fakeClock(), [async () => (await hold.opened, more([IDS[0]], 3)), finished(IDS.slice(1))]);
    const h = mount({ "GET /library": [listAnswer(LIST)], "POST /classify": c.steps });
    await waitFor(() => expect(c.starts).toHaveLength(1));
    h.rerender({ session: null });
    expect(h.result.current).toMatchObject({ library: null, labelling: { kind: "idle" } });
    await act(async () => {
      hold.open();
      await settle();
    });
    expect(c.starts).toHaveLength(1);
    expect(h.result.current).toMatchObject({ library: null, labelling: { kind: "idle" } });
    expect(h.store.getItem(COPY_STORAGE_KEY)).toBeNull();
  });

  it("changing account during a wait: the loop ends without another call", async () => {
    const wait = gate();
    const clock = fakeClock();
    clock.hold = wait.opened;
    const c = classifyScript(clock, [more([IDS[0]], 3), finished(IDS.slice(1))]);
    const h = mount({ "GET /library": [listAnswer(LIST)], "POST /classify": c.steps }, clock);
    await waitFor(() => expect(clock.sleeps).toHaveLength(1));
    h.rerender({ session: { email: "second@example.com", token: "tok-2" } });
    await act(async () => {
      wait.open();
      await settle();
    });
    // The first account's loop made its one call; the second account's own loop made the other.
    const classifyAuth = h.server.calls.filter((call) => call.key === "POST /classify").map((call) => call.auth);
    expect(classifyAuth.filter((auth) => auth === `Bearer ${SESSION.token}`)).toHaveLength(1);
  });
});
