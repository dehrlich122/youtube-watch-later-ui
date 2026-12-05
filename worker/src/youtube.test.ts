// The YouTube client against a fake `fetch`: the requests it sends, how it maps what comes back, and its failures.
// Nothing here reaches the real YouTube; every id, key and value is invented.
import { describe, expect, it } from "vitest";
import {
  createYouTubeClient,
  ENRICH_PASS_SIZE,
  YOUTUBE_FIELDS,
  YOUTUBE_IDS_PER_CALL,
  YOUTUBE_PARTS,
} from "./youtube";
import { QUOTA_MESSAGE, UPSTREAM_MESSAGE } from "./youtubeFake";

const BASE = "https://youtube.example.com/youtube/v3";
const KEY = "test-only-key-0123456789";

/** What the fake `fetch` saw for each call, in order. */
interface Seen {
  url: URL;
  ids: string[];
}

type Answer = Response | Promise<Response> | Error;

/** A `fetch` that answers each call through `answer(ids, callNumber)`, and tracks how many were open at once. */
function fakeFetch(answer: (ids: string[], call: number) => Answer) {
  const seen: Seen[] = [];
  const state = { inFlight: 0, maxInFlight: 0 };
  const fetcher = (async (input: string | URL | Request) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const ids = (url.searchParams.get("id") ?? "").split(",");
    seen.push({ url, ids });
    state.inFlight++;
    state.maxInFlight = Math.max(state.maxInFlight, state.inFlight);
    try {
      const result = answer(ids, seen.length - 1);
      if (result instanceof Error) throw result;
      return await result;
    } finally {
      state.inFlight--;
    }
  }) as typeof fetch;
  return { fetcher, seen, state };
}

function client(fetcher: typeof fetch, apiBase = BASE) {
  return createYouTubeClient({ apiBase, apiKey: KEY }, fetcher);
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

/** A minimal item YouTube could return for `id`. */
function item(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    snippet: { publishedAt: "2021-03-04T05:06:07Z", categoryId: "27", description: `About ${id}` },
    contentDetails: { duration: "PT15M" },
    statistics: { viewCount: "4200" },
    ...over,
  };
}

/** Answers every id it is asked about with a minimal item. */
function answerAll(ids: string[]): Response {
  return json({ items: ids.map((id) => item(id)) });
}

function idsOf(count: number, prefix = "vid"): string[] {
  return Array.from({ length: count }, (_, i) => `${prefix}${String(i).padStart(4, "0")}`);
}

function failureOf(result: Awaited<ReturnType<ReturnType<typeof client>["fetchDetails"]>>) {
  if (result.ok) throw new Error("expected a failure");
  return result;
}

describe("the requests", () => {
  it("sends one GET per 50 ids, with part, fields, id and key", async () => {
    const { fetcher, seen } = fakeFetch(answerAll);
    const ids = idsOf(120);
    const result = await client(fetcher).fetchDetails(ids);
    expect(result.ok).toBe(true);
    expect(seen.map((s) => s.ids.length).sort((a, b) => a - b)).toEqual([20, 50, 50]);
    expect(seen.flatMap((s) => s.ids).sort()).toEqual(ids);
    for (const { url } of seen) {
      expect(url.origin + url.pathname).toBe(`${BASE}/videos`);
      expect(url.searchParams.get("part")).toBe(YOUTUBE_PARTS);
      expect(url.searchParams.get("fields")).toBe(YOUTUBE_FIELDS);
      expect(url.searchParams.get("key")).toBe(KEY);
      expect([...url.searchParams.keys()].sort()).toEqual(["fields", "id", "key", "part"]);
    }
    // The first call holds the first 50 ids, in order.
    expect(seen[0].ids).toEqual(ids.slice(0, YOUTUBE_IDS_PER_CALL));
  });

  it("uses GET (the default) and tolerates a trailing slash on the base", async () => {
    const { fetcher, seen } = fakeFetch(answerAll);
    await client(fetcher, `${BASE}/`).fetchDetails(["aaa"]);
    expect(seen[0].url.pathname).toBe("/youtube/v3/videos");
  });

  it("sends nothing for no ids", async () => {
    const { fetcher, seen } = fakeFetch(answerAll);
    expect(await client(fetcher).fetchDetails([])).toEqual({ ok: true, details: new Map(), missing: [] });
    expect(seen).toHaveLength(0);
  });

  it("never has more than six calls in flight, and reaches six, for 500 ids", async () => {
    const gates: Array<() => void> = [];
    const { fetcher, seen, state } = fakeFetch(
      (ids) =>
        new Promise<Response>((resolve) => {
          gates.push(() => resolve(answerAll(ids)));
        }),
    );
    const pending = client(fetcher).fetchDetails(idsOf(ENRICH_PASS_SIZE));
    // Release the calls one at a time as they appear, until all ten have been sent and answered.
    for (let released = 0; released < 10; released++) {
      while (gates.length <= released) await new Promise((resolve) => setTimeout(resolve, 0));
      expect(state.inFlight).toBeLessThanOrEqual(6);
      gates[released]();
    }
    const result = await pending;
    expect(result.ok && result.details.size).toBe(ENRICH_PASS_SIZE);
    expect(seen).toHaveLength(10);
    expect(state.maxInFlight).toBe(6);
  });

  it("throws for more than ENRICH_PASS_SIZE ids or a repeated id, sending nothing", async () => {
    const { fetcher, seen } = fakeFetch(answerAll);
    await expect(client(fetcher).fetchDetails(idsOf(ENRICH_PASS_SIZE + 1))).rejects.toThrow();
    await expect(client(fetcher).fetchDetails(["aaa", "bbb", "aaa"])).rejects.toThrow();
    expect(seen).toHaveLength(0);
  });
});

describe("mapping an item", () => {
  async function mapped(extra: Record<string, unknown>) {
    const { fetcher } = fakeFetch((ids) => json({ items: [item(ids[0], extra)] }));
    const result = await client(fetcher).fetchDetails(["abc"]);
    if (!result.ok) throw new Error("expected success");
    return result.details.get("abc");
  }

  it("maps every field", async () => {
    expect(
      await mapped({
        snippet: {
          publishedAt: "2021-03-04T06:06:07+01:00",
          categoryId: "28",
          tags: ["one", "two"],
          description: "Words.\nMore words.",
          defaultAudioLanguage: "en",
          defaultLanguage: "fr",
        },
        contentDetails: { duration: "PT1H2M3S" },
        statistics: { viewCount: "1234567" },
        topicDetails: { topicCategories: ["https://en.wikipedia.org/wiki/Science"] },
      }),
    ).toEqual({
      uploadedAt: "2021-03-04T05:06:07.000Z",
      lengthSeconds: 3723,
      categoryId: "28",
      tags: ["one", "two"],
      description: "Words.\nMore words.",
      viewCount: 1234567,
      language: "en",
      topicCategories: ["https://en.wikipedia.org/wiki/Science"],
    });
  });

  it("leaves out an absent viewCount, but keeps a view count of zero", async () => {
    expect(await mapped({ statistics: {} })).not.toHaveProperty("viewCount");
    expect(await mapped({ statistics: undefined })).not.toHaveProperty("viewCount");
    expect(await mapped({ statistics: { viewCount: "0" } })).toMatchObject({ viewCount: 0 });
    expect(await mapped({ statistics: { viewCount: "many" } })).not.toHaveProperty("viewCount");
  });

  it("leaves out a length of zero, P0D or no duration, and keeps day-long ones", async () => {
    expect(await mapped({ contentDetails: { duration: "P0D" } })).not.toHaveProperty("lengthSeconds");
    expect(await mapped({ contentDetails: { duration: "PT0S" } })).not.toHaveProperty("lengthSeconds");
    expect(await mapped({ contentDetails: { duration: "nonsense" } })).not.toHaveProperty("lengthSeconds");
    expect(await mapped({ contentDetails: {} })).not.toHaveProperty("lengthSeconds");
    expect(await mapped({ contentDetails: { duration: "P1DT2H" } })).toMatchObject({ lengthSeconds: 93600 });
  });

  it("uses defaultLanguage when there is no audio language, and nothing when there is neither", async () => {
    const snippet = (extra: Record<string, unknown>) => ({
      publishedAt: "2021-03-04T05:06:07Z",
      categoryId: "27",
      description: "d",
      ...extra,
    });
    expect(await mapped({ snippet: snippet({ defaultLanguage: "de" }) })).toMatchObject({ language: "de" });
    expect(await mapped({ snippet: snippet({ defaultAudioLanguage: "es", defaultLanguage: "de" }) })).toMatchObject({
      language: "es",
    });
    expect(await mapped({ snippet: snippet({}) })).not.toHaveProperty("language");
    expect(await mapped({ snippet: snippet({ defaultAudioLanguage: "" }) })).not.toHaveProperty("language");
  });

  it("leaves out empty or absent tags and topic categories", async () => {
    const snippet = { publishedAt: "2021-03-04T05:06:07Z", categoryId: "27", description: "d", tags: [] };
    const result = await mapped({ snippet, topicDetails: { topicCategories: [] } });
    expect(result).not.toHaveProperty("tags");
    expect(result).not.toHaveProperty("topicCategories");
    expect(await mapped({ topicDetails: {} })).not.toHaveProperty("topicCategories");
  });

  it("keeps an empty description as an empty string", async () => {
    const snippet = { publishedAt: "2021-03-04T05:06:07Z", categoryId: "27", description: "" };
    expect(await mapped({ snippet })).toMatchObject({ description: "" });
  });
});

describe("the answer", () => {
  it("reports the ids YouTube leaves out as missing, in the order asked", async () => {
    const { fetcher } = fakeFetch((ids) => json({ items: ids.filter((id) => id !== "bbb" && id !== "ddd").map((id) => item(id)) }));
    const result = await client(fetcher).fetchDetails(["aaa", "bbb", "ccc", "ddd", "eee"]);
    expect(result.ok && [...result.details.keys()]).toEqual(["aaa", "ccc", "eee"]);
    expect(result.ok && result.missing).toEqual(["bbb", "ddd"]);
  });

  it("covers every asked id exactly once across calls, missing ones in asked order", async () => {
    const ids = idsOf(120);
    const gone = new Set([ids[110], ids[3], ids[60]]);
    const { fetcher } = fakeFetch((asked) => json({ items: asked.filter((id) => !gone.has(id)).map((id) => item(id)) }));
    const result = await client(fetcher).fetchDetails(ids);
    expect(result.ok && result.missing).toEqual([ids[3], ids[60], ids[110]]);
    expect(result.ok && result.details.size).toBe(117);
  });

  it("treats a body with no items as nothing found", async () => {
    const { fetcher } = fakeFetch(() => json({}));
    const result = await client(fetcher).fetchDetails(["aaa", "bbb"]);
    expect(result).toEqual({ ok: true, details: new Map(), missing: ["aaa", "bbb"] });
  });

  it("ignores an item for an id it was not asked about and takes the first of a repeat", async () => {
    const { fetcher } = fakeFetch(() =>
      json({ items: [item("zzz"), item("aaa", { snippet: { publishedAt: "2020-01-01T00:00:00Z", categoryId: "1", description: "first" } }), item("aaa")] }),
    );
    const result = await client(fetcher).fetchDetails(["aaa"]);
    expect(result.ok && [...result.details.keys()]).toEqual(["aaa"]);
    expect(result.ok && result.details.get("aaa")?.description).toBe("first");
  });
});

describe("the failures", () => {
  function quotaBody(reason: string) {
    return json({ error: { code: 403, message: "invented upstream words", errors: [{ reason, domain: "youtube.quota" }] } }, 403);
  }

  it.each(["quotaExceeded", "dailyLimitExceeded"])("answers quota for a 403 with reason %s", async (reason) => {
    const { fetcher } = fakeFetch(() => quotaBody(reason));
    const failure = failureOf(await client(fetcher).fetchDetails(["aaa"]));
    expect(failure).toEqual({ ok: false, failure: "quota", message: QUOTA_MESSAGE });
  });

  it("answers upstream for a 403 for another reason, or one that cannot be read", async () => {
    for (const response of [
      () => quotaBody("forbidden"),
      () => json({ error: {} }, 403),
      () => new Response("<html>no</html>", { status: 403 }),
    ]) {
      const { fetcher } = fakeFetch(response);
      expect(failureOf(await client(fetcher).fetchDetails(["aaa"]))).toEqual({
        ok: false,
        failure: "upstream",
        message: UPSTREAM_MESSAGE,
      });
    }
  });

  it("answers upstream for a 500, a 429, a network rejection, and a body that is not JSON", async () => {
    const answers: Array<() => Answer> = [
      () => json({ error: { message: "invented" } }, 500),
      () => json({ items: [] }, 429),
      () => new TypeError("connection reset at https://youtube.example.com"),
      () => new Response("<html>not json</html>", { status: 200 }),
      () => json("a string"),
      () => json([]),
      () => json({ items: "no" }),
      () => json({ items: [{ snippet: {} }] }),
      () => json({ items: [item("aaa", { snippet: { publishedAt: "not a date" } })] }),
    ];
    for (const answer of answers) {
      const { fetcher } = fakeFetch(answer);
      expect(failureOf(await client(fetcher).fetchDetails(["aaa"]))).toEqual({
        ok: false,
        failure: "upstream",
        message: UPSTREAM_MESSAGE,
      });
    }
  });

  it("fails the whole fetch when any one call fails, even though the others succeeded", async () => {
    const ids = idsOf(120);
    const { fetcher, seen } = fakeFetch((asked, call) => (call === 1 ? json({}, 500) : answerAll(asked)));
    const failure = failureOf(await client(fetcher).fetchDetails(ids));
    expect(failure.failure).toBe("upstream");
    expect(seen).toHaveLength(3);
  });

  it("prefers quota over upstream when different calls fail differently", async () => {
    const { fetcher } = fakeFetch((asked, call) => (call === 0 ? json({}, 500) : call === 2 ? quotaBody("quotaExceeded") : answerAll(asked)));
    expect(failureOf(await client(fetcher).fetchDetails(idsOf(120))).failure).toBe("quota");
  });

  it("never puts the key, the URL or YouTube's own words in a message", async () => {
    const answers: Array<() => Answer> = [
      () => quotaBody("quotaExceeded"),
      () => json({ error: { message: `invented upstream words ${KEY}` } }, 500),
      () => new Error(`fetch failed: ${BASE}/videos?key=${KEY}`),
    ];
    for (const answer of answers) {
      const { fetcher } = fakeFetch(answer);
      const failure = failureOf(await client(fetcher).fetchDetails(["aaa"]));
      expect(JSON.stringify(failure)).not.toContain(KEY);
      expect(JSON.stringify(failure)).not.toContain("youtube.example.com");
      expect(JSON.stringify(failure)).not.toContain("invented upstream words");
    }
  });
});
