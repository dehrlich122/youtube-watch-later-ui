import { describe, expect, it } from "vitest";
import { applyEnriched, applyMarks, type ApiContext, fetchLibrary, fetchLog, MAX_ENRICH_PASSES, runEnrichment, runEnrichPass, sendImport, sendMark } from "./libraryApi";
import { libraryOf, payloadOf, storedVideo } from "./importTestBuilders";

const BASE = "https://worker.example.com";
const TOKEN = "tok-secret-1";

interface Seen {
  url: string;
  init: RequestInit;
}

/** A fake `fetch` that answers with `answers` in turn (the last one repeats) and notes what it was asked. */
function scripted(...answers: Array<{ status?: number; body: unknown } | "network-error">) {
  const seen: Seen[] = [];
  const fake = (async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    const answer = answers[Math.min(seen.length - 1, answers.length - 1)];
    if (answer === "network-error") throw new TypeError("failed");
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });
  }) as unknown as typeof fetch;
  const ctx: ApiContext = { baseUrl: BASE, token: TOKEN, fetch: fake };
  return { ctx, seen };
}

const video = (id: string, over = {}) => storedVideo(id, over);
const pass = (handled: number, remaining: number, videos = [] as ReturnType<typeof video>[]) => ({ body: { handled, remaining, videos } });

describe("the four calls", () => {
  it("GET /library with the token in the header and no body", async () => {
    const { ctx, seen } = scripted({ body: { awaitingEnrichment: 0 } });
    const result = await fetchLibrary(ctx);
    expect(result).toEqual({ ok: true, value: { awaitingEnrichment: 0 } });
    expect(seen[0].url).toBe(`${BASE}/library`);
    expect(seen[0].init.method).toBe("GET");
    expect(seen[0].init.body).toBeUndefined();
    expect(seen[0].init.headers).toEqual({ Authorization: `Bearer ${TOKEN}` });
  });

  it("POST /import with { payload, via } as JSON", async () => {
    const { ctx, seen } = scripted({ body: { library: libraryOf([]), summary: {}, first: true, awaitingEnrichment: 0 } });
    const payload = payloadOf([{ id: "aaaaaaaaaaa" }]);
    await sendImport(ctx, payload, "paste");
    expect(seen[0].url).toBe(`${BASE}/import`);
    expect(seen[0].init.method).toBe("POST");
    expect(JSON.parse(seen[0].init.body as string)).toEqual({ payload, via: "paste" });
    expect(seen[0].init.headers).toEqual({ "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` });
  });

  it("POST /enrich with no body, and GET /log", async () => {
    const enrich = scripted(pass(0, 0));
    await runEnrichPass(enrich.ctx);
    expect(enrich.seen[0].url).toBe(`${BASE}/enrich`);
    expect(enrich.seen[0].init.method).toBe("POST");
    expect(enrich.seen[0].init.body).toBeUndefined();
    const log = scripted({ body: { version: 1, entries: [] } });
    expect(await fetchLog(log.ctx)).toEqual({ ok: true, value: { version: 1, entries: [] } });
    expect(log.seen[0].url).toBe(`${BASE}/log`);
    expect(log.seen[0].init.method).toBe("GET");
  });

  it("hands back an error body as it is, and a dead network as a message", async () => {
    const refused = scripted({ status: 401, body: { code: "unauthenticated", message: "Sign in again." } });
    expect(await fetchLibrary(refused.ctx)).toEqual({ ok: false, status: 401, error: { code: "unauthenticated", message: "Sign in again." } });
    const dead = await fetchLibrary(scripted("network-error").ctx);
    expect(dead.ok).toBe(false);
    if (!dead.ok) expect(dead.error.message).toMatch(/Could not reach the server/);
  });
});

describe("sendMark", () => {
  it("PATCH /video/<encoded id> with the patch as JSON and the session header, and hands back the stored video", async () => {
    const stored = video("a b/c", { watched: true });
    const { ctx, seen } = scripted({ body: stored });
    const result = await sendMark(ctx, "a b/c", { watched: true });
    expect(result).toEqual({ ok: true, value: stored });
    expect(seen[0].url).toBe(`${BASE}/video/a%20b%2Fc`);
    expect(seen[0].init.method).toBe("PATCH");
    expect(JSON.parse(seen[0].init.body as string)).toEqual({ watched: true });
    expect(seen[0].init.headers).toEqual({ "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` });
  });

  it("hands back a refusal as it is, and a dead network as a message", async () => {
    const refused = scripted({ status: 404, body: { code: "not-found", message: "That video is not on your list." } });
    expect(await sendMark(refused.ctx, "a", { hidden: true })).toEqual({ ok: false, status: 404, error: { code: "not-found", message: "That video is not on your list." } });
    const dead = await sendMark(scripted("network-error").ctx, "a", { hidden: true });
    expect(dead.ok).toBe(false);
  });
});

describe("applyMarks", () => {
  it("lays each mark over its video in order (a later one wins), leaves the rest and the input alone", () => {
    const library = libraryOf([video("a"), video("b"), video("c")], { archive: [video("z")] });
    const before = JSON.stringify(library);
    const result = applyMarks(library, [
      { id: "a", patch: { watched: true } },
      { id: "b", patch: { hidden: true } },
      { id: "a", patch: { watched: false, hidden: true } },
      { id: "zzz", patch: { hidden: true } },
    ]);
    expect(result.videos.map((v) => [v.id, v.watched, v.hidden])).toEqual([["a", false, true], ["b", false, true], ["c", false, false]]);
    expect(result.videos[2]).toBe(library.videos[2]);
    expect(result.updatedAt).toBe(library.updatedAt);
    expect(result.archive).toEqual(library.archive);
    expect(JSON.stringify(library)).toBe(before);
  });

  it("returns the list itself when there is nothing to lay over, or only an id that is not on it", () => {
    const library = libraryOf([video("a")]);
    expect(applyMarks(library, [])).toBe(library);
    expect(applyMarks(library, [{ id: "nope", patch: { watched: true } }])).toBe(library);
  });
});

describe("applyEnriched", () => {
  it("swaps each video in by id, keeps the order, ignores an id that is not on the list, and leaves its input alone", () => {
    const library = libraryOf([video("a"), video("b"), video("c")], { archive: [video("z")] });
    const before = JSON.stringify(library);
    const result = applyEnriched(library, [video("c", { enrichment: "found" }), video("zzz", { enrichment: "found" }), video("a", { enrichment: "not-found" })]);
    expect(result.videos.map((v) => [v.id, v.enrichment])).toEqual([["a", "not-found"], ["b", undefined], ["c", "found"]]);
    expect(result.updatedAt).toBe(library.updatedAt);
    expect(result.archive).toEqual(library.archive);
    expect(JSON.stringify(library)).toBe(before);
  });

  it("returns the list as it is when there is nothing to swap", () => {
    const library = libraryOf([video("a")]);
    expect(applyEnriched(library, [])).toBe(library);
  });
});

describe("runEnrichment", () => {
  const never = () => false;

  it("makes no request when nothing waits", async () => {
    const { ctx, seen } = scripted(pass(0, 0));
    const passes: unknown[] = [];
    const end = await runEnrichment(ctx, { total: 0, onPass: (p) => passes.push(p), shouldStop: never });
    expect(end).toEqual({ ok: true, done: 0, stopped: false });
    expect(seen).toHaveLength(0);
    expect(passes).toEqual([]);
  });

  it("runs passes until nothing remains, reporting each with the videos it changed and the count done so far", async () => {
    const { ctx, seen } = scripted(pass(4, 6, [video("a")]), pass(4, 2, [video("b")]), pass(2, 0, [video("c")]));
    const passes: Array<{ ids: string[]; done: number; total: number; remaining: number }> = [];
    const end = await runEnrichment(ctx, { total: 10, onPass: (p) => passes.push({ ids: p.videos.map((v) => v.id), done: p.done, total: p.total, remaining: p.remaining }), shouldStop: never });
    expect(end).toEqual({ ok: true, done: 10, stopped: false });
    expect(seen).toHaveLength(3);
    expect(passes).toEqual([
      { ids: ["a"], done: 4, total: 10, remaining: 6 },
      { ids: ["b"], done: 8, total: 10, remaining: 2 },
      { ids: ["c"], done: 10, total: 10, remaining: 0 },
    ]);
  });

  it("stops at the first error, returns it with what was done, and makes no further request", async () => {
    const { ctx, seen } = scripted(pass(3, 7), { status: 503, body: { code: "youtube-unavailable", message: "YouTube's daily limit is used up." } }, pass(7, 0));
    const passes: number[] = [];
    const end = await runEnrichment(ctx, { total: 10, onPass: (p) => passes.push(p.done), shouldStop: never });
    expect(end).toEqual({ ok: false, status: 503, error: { code: "youtube-unavailable", message: "YouTube's daily limit is used up." }, done: 3 });
    expect(seen).toHaveLength(2);
    expect(passes).toEqual([3]);
  });

  it("treats a pass that handled nothing while videos remain as an error worded for a person", async () => {
    const { ctx, seen } = scripted(pass(0, 5));
    const end = await runEnrichment(ctx, { total: 5, onPass: () => undefined, shouldStop: never });
    expect(end.ok).toBe(false);
    if (!end.ok) {
      expect(end.error.message).toMatch(/no progress/);
      expect(end.error.message).toMatch(/try again later/i);
      expect(end.done).toBe(0);
    }
    expect(seen).toHaveLength(1);
  });

  it("treats remaining that does not fall as no progress, even when handled is above 0", async () => {
    const { ctx, seen } = scripted(pass(2, 8), pass(2, 8));
    const end = await runEnrichment(ctx, { total: 10, onPass: () => undefined, shouldStop: never });
    expect(end.ok).toBe(false);
    expect(seen).toHaveLength(2);
  });

  it("is bounded: a Worker that always handles one and never gets lower than the pass before ends in an error", async () => {
    let remaining = 1_000_000;
    const seen: number[] = [];
    const fake = (async () => {
      seen.push(1);
      remaining -= 1;
      return new Response(JSON.stringify({ handled: 1, remaining, videos: [] }), { status: 200 });
    }) as unknown as typeof fetch;
    const end = await runEnrichment({ baseUrl: BASE, token: TOKEN, fetch: fake }, { total: 1_000_000, onPass: () => undefined, shouldStop: never });
    expect(end.ok).toBe(false);
    expect(seen).toHaveLength(MAX_ENRICH_PASSES);
  });

  it("stops quietly between passes when shouldStop says so, and drops an answer that arrives after it", async () => {
    let stop = false;
    const { ctx, seen } = scripted(pass(3, 7, [video("a")]), pass(3, 4, [video("b")]));
    const passes: number[] = [];
    const end = await runEnrichment(ctx, { total: 10, onPass: (p) => { passes.push(p.done); stop = true; }, shouldStop: () => stop });
    expect(end).toEqual({ ok: true, done: 3, stopped: true });
    expect(seen).toHaveLength(1);
    expect(passes).toEqual([3]);

    stop = false;
    const second = scripted(pass(3, 7));
    const late = await runEnrichment(second.ctx, { total: 10, onPass: () => passes.push(-1), shouldStop: () => second.seen.length > 0 });
    expect(late).toEqual({ ok: true, done: 0, stopped: true });
    expect(passes).toEqual([3]);

    const before = scripted(pass(3, 7));
    expect(await runEnrichment(before.ctx, { total: 10, onPass: () => undefined, shouldStop: () => true })).toEqual({ ok: true, done: 0, stopped: true });
    expect(before.seen).toHaveLength(0);
  });

  it("never puts the token into an error", async () => {
    const { ctx } = scripted("network-error");
    const end = await runEnrichment(ctx, { total: 3, onPass: () => undefined, shouldStop: never });
    expect(JSON.stringify(end)).not.toContain(TOKEN);
  });
});
