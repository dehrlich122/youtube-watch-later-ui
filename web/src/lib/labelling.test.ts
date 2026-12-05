import { CLASSIFY_PASS_GAP_SECONDS, type ClassifyNext, LABELS_VERSION, type Video } from "shared";
import { describe, expect, it } from "vitest";
import { storedVideo } from "./importTestBuilders";
import { type ApiContext } from "./libraryApi";
import { hasVideosToLabel, type LabellingOptions, labellingProgress, MAX_LABELLING_PASSES, runLabelling } from "./labelling";

const BASE = "https://worker.example.com";

type Answer = { status?: number; body: unknown } | "network-error";

/** A fake `fetch` that answers in turn (the last one repeats), noting when each request was sent and whether another was still open. */
function scripted(clock: Clock, ...answers: Answer[]) {
  const starts: number[] = [];
  let open = 0;
  let mostOpen = 0;
  const fake = (async () => {
    starts.push(clock.t);
    open++;
    mostOpen = Math.max(mostOpen, open);
    await Promise.resolve();
    open--;
    const answer = answers[Math.min(starts.length - 1, answers.length - 1)];
    if (answer === "network-error") throw new TypeError("failed");
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });
  }) as unknown as typeof fetch;
  const ctx: ApiContext = { baseUrl: BASE, token: "tok", fetch: fake };
  return { ctx, starts, mostOpen: () => mostOpen };
}

/** Fake time: `sleep` moves it, nothing else does. */
interface Clock {
  t: number;
  sleeps: number[];
  options: Pick<LabellingOptions, "sleep" | "now">;
}
function fakeClock(): Clock {
  const clock: Clock = {
    t: 1_000_000,
    sleeps: [],
    options: {
      now: () => clock.t,
      sleep: async (ms) => {
        clock.sleeps.push(ms);
        clock.t += ms;
      },
    },
  };
  return clock;
}

const labelled = (id: string): Video => storedVideo(id, { enrichment: "found", classification: "done", labelsVersion: LABELS_VERSION, genre: "History" });
const pass = (handled: number, remaining: number, next: ClassifyNext, videos: Video[] = []): Answer => ({ body: { handled, remaining, videos, next } });
const more = (ids: string[], remaining: number) => pass(ids.length, remaining, { action: "more" }, ids.map(labelled));
const finished = (ids: string[] = []) => pass(ids.length, 0, { action: "finished" }, ids.map(labelled));
const retry = (afterSeconds: number, reason: "busy" | "minute-limit" = "busy") => pass(0, 5, { action: "retry", reason, afterSeconds });

function run(answers: Answer[], over: Partial<LabellingOptions> = {}) {
  const clock = fakeClock();
  const server = scripted(clock, ...answers);
  const seen: string[][] = [];
  const result = runLabelling(server.ctx, { onPass: (videos) => seen.push(videos.map((v) => v.id)), shouldStop: () => false, ...clock.options, ...over });
  return { clock, server, seen, result };
}

describe("labellingProgress", () => {
  const found = (id: string, over: Partial<Video> = {}) => storedVideo(id, { enrichment: "found", ...over });

  it("a fresh list is 0 of every found video", () => {
    expect(labellingProgress([found("a"), found("b"), found("c")])).toEqual({ done: 0, total: 3 });
  });

  it("a part-labelled list picked up later reads the labels already there", () => {
    const videos = [labelled("a"), labelled("b"), found("c"), found("d")];
    expect(labellingProgress(videos)).toEqual({ done: 2, total: 4 });
  });

  it("counts a failed video as done", () => {
    expect(labellingProgress([found("a", { classification: "failed", labelsVersion: LABELS_VERSION }), found("b")])).toEqual({ done: 1, total: 2 });
  });

  it("QA-006: counts a video labelled under an older list as waiting, in the total", () => {
    // Old-version labels: `classification` is there, `labelsVersion` is absent (1) or below the current one.
    const old = [found("a", { classification: "done" }), found("b", { classification: "failed", labelsVersion: 1 }), found("c", { classification: "done" })];
    expect(labellingProgress(old)).toEqual({ done: 0, total: 3 });
    expect(labellingProgress([...old, labelled("d")])).toEqual({ done: 1, total: 4 });
    expect(hasVideosToLabel(old)).toBe(true);
  });

  it("leaves out unavailable, not-found and not-yet-enriched videos from both numbers", () => {
    const videos = [
      found("a", { unavailable: true }),
      found("b", { unavailable: true, classification: "done" }),
      storedVideo("c", { enrichment: "not-found", unavailable: true }),
      storedVideo("d"),
      labelled("e"),
      found("f"),
    ];
    expect(labellingProgress(videos)).toEqual({ done: 1, total: 2 });
  });

  it("is 0 of 0 for an empty list, and hasVideosToLabel follows the same rule", () => {
    expect(labellingProgress([])).toEqual({ done: 0, total: 0 });
    expect(hasVideosToLabel([labelled("a"), found("b", { unavailable: true }), storedVideo("c")])).toBe(false);
    expect(hasVideosToLabel([labelled("a"), found("b")])).toBe(true);
  });
});

describe("runLabelling", () => {
  it("three more passes then finished: four calls, one at a time, each at least the gap after the last start", async () => {
    const h = run([more(["a"], 3), more(["b"], 2), more(["c"], 1), finished(["d"])]);
    expect(await h.result).toEqual({ kind: "finished" });
    expect(h.server.starts).toHaveLength(4);
    expect(h.server.mostOpen()).toBe(1);
    for (let i = 1; i < 4; i++) expect(h.server.starts[i] - h.server.starts[i - 1]).toBeGreaterThanOrEqual(CLASSIFY_PASS_GAP_SECONDS * 1000);
    expect(h.seen).toEqual([["a"], ["b"], ["c"], ["d"]]);
  });

  it("makes no wait before the first call", async () => {
    const h = run([finished()]);
    await h.result;
    expect(h.clock.sleeps).toEqual([]);
  });

  it("retry waits the seconds it names, then asks again; the next pass keeps the gap", async () => {
    const h = run([retry(30), more(["a"], 1), finished(["b"])]);
    expect(await h.result).toEqual({ kind: "finished" });
    expect(h.clock.sleeps[0]).toBe(30_000);
    expect(h.server.starts[1] - h.server.starts[0]).toBe(30_000);
    expect(h.server.starts[2] - h.server.starts[1]).toBe(5000);
  });

  it("a retry shorter than the gap still waits the gap from the start of the pass", async () => {
    const h = run([retry(1), finished()]);
    await h.result;
    expect(h.server.starts[1] - h.server.starts[0]).toBe(5000);
  });

  it("three retries in a row, of either reason, pause it after the third without waiting again", async () => {
    const h = run([retry(30), retry(60, "minute-limit"), retry(30)]);
    expect(await h.result).toEqual({ kind: "paused" });
    expect(h.server.starts).toHaveLength(3);
    expect(h.clock.sleeps).toEqual([30_000, 60_000]);
  });

  it("a pass that labels something starts the count again: retry, more, retry, retry, more does not pause", async () => {
    const h = run([retry(30), more(["a"], 4), retry(30), retry(30), more(["b"], 2), finished(["c"])]);
    expect(await h.result).toEqual({ kind: "finished" });
    expect(h.server.starts).toHaveLength(6);
  });

  it("daily-limit ends the run as such, after applying nothing", async () => {
    const h = run([pass(0, 40, { action: "daily-limit" })]);
    expect(await h.result).toEqual({ kind: "daily-limit" });
    expect(h.server.starts).toHaveLength(1);
    expect(h.seen).toEqual([]);
  });

  it("an error answer stops the run with the error as it came", async () => {
    const error = { code: "labelling-unavailable", message: "The labelling service refused the request." };
    const h = run([more(["a"], 3), { status: 503, body: error }]);
    expect(await h.result).toEqual({ kind: "failed", error });
    expect(h.server.starts).toHaveLength(2);
  });

  it("a rejected fetch stops the run with the could-not-reach message", async () => {
    const h = run(["network-error"]);
    const end = await h.result;
    expect(end.kind).toBe("failed");
    if (end.kind === "failed") expect(end.error.message).toMatch(/Could not reach the server/);
  });

  it("a more with handled 0 and no videos is a failure, not a loop", async () => {
    const h = run([pass(0, 7, { action: "more" })]);
    const end = await h.result;
    expect(h.server.starts).toHaveLength(1);
    expect(end.kind).toBe("failed");
    if (end.kind === "failed") expect(end.error.message).toMatch(/no progress/);
  });

  it("a more with handled 0 but videos (another device labelled them) applies them and goes on", async () => {
    const h = run([pass(0, 5, { action: "more" }, [labelled("a"), labelled("b")]), finished(["c"])]);
    expect(await h.result).toEqual({ kind: "finished" });
    expect(h.seen).toEqual([["a", "b"], ["c"]]);
    expect(h.server.starts).toHaveLength(2);
  });

  it("a more with handled 0 and videos does not count as a retry or reset the retries", async () => {
    const h = run([retry(30), pass(0, 5, { action: "more" }, [labelled("a")]), retry(30), retry(30)]);
    expect(await h.result).toEqual({ kind: "paused" });
    expect(h.server.starts).toHaveLength(4);
  });

  it("finished ends the run even when the list still has waiting videos, with no second call", async () => {
    const h = run([pass(0, 0, { action: "finished" })]);
    expect(await h.result).toEqual({ kind: "finished" });
    expect(h.server.starts).toHaveLength(1);
  });

  it("is bounded: a Worker that always says more with new videos ends as a failure", async () => {
    const h = run([more(["a"], 1)]);
    const end = await h.result;
    expect(h.server.starts).toHaveLength(MAX_LABELLING_PASSES);
    expect(end.kind).toBe("failed");
  });

  it("shouldStop ends it before any call", async () => {
    const h = run([finished()], { shouldStop: () => true });
    expect(await h.result).toEqual({ kind: "stopped" });
    expect(h.server.starts).toHaveLength(0);
  });

  it("shouldStop during a wait ends the run without another call", async () => {
    let stop = false;
    const clock = fakeClock();
    const server = scripted(clock, more(["a"], 1));
    const seen: string[][] = [];
    const end = await runLabelling(server.ctx, {
      onPass: (videos) => seen.push(videos.map((v) => v.id)),
      shouldStop: () => stop,
      now: clock.options.now,
      sleep: async () => {
        stop = true;
      },
    });
    expect(end).toEqual({ kind: "stopped" });
    expect(server.starts).toHaveLength(1);
    expect(seen).toEqual([["a"]]);
  });

  it("an answer that arrives after shouldStop turned true is dropped", async () => {
    let stop = false;
    const clock = fakeClock();
    const server = scripted(clock, more(["a"], 1));
    const seen: string[][] = [];
    const ctx: ApiContext = {
      ...server.ctx,
      fetch: (async (...args: Parameters<typeof fetch>) => {
        const response = await server.ctx.fetch(...args);
        stop = true;
        return response;
      }) as typeof fetch,
    };
    const end = await runLabelling(ctx, { onPass: (videos) => seen.push(videos.map((v) => v.id)), shouldStop: () => stop, ...clock.options });
    expect(end).toEqual({ kind: "stopped" });
    expect(seen).toEqual([]);
  });

  it("shouldYield ends the run before the next call but still applies the pass in flight", async () => {
    let yielding = false;
    const clock = fakeClock();
    const server = scripted(clock, more(["a"], 1));
    const seen: string[][] = [];
    const end = await runLabelling(server.ctx, {
      onPass: (videos) => {
        seen.push(videos.map((v) => v.id));
        yielding = true;
      },
      shouldStop: () => false,
      shouldYield: () => yielding,
      ...clock.options,
    });
    expect(end).toEqual({ kind: "stopped" });
    expect(server.starts).toHaveLength(1);
    expect(seen).toEqual([["a"]]);
  });
});
