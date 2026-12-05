// The Gemini labeller against a fake `fetch`, clock and timer: the request it sends, how each answer maps to a
// `LabelResult`, and that the key stays out of every result and log line. Nothing here reaches Google; the key is a dummy.
import { ENERGY_LEVELS, FORMATS, GENRES } from "shared";
import { describe, expect, it, vi } from "vitest";
import type { Env } from "./env";
import {
  GEMINI_API_REVISION,
  geminiLabeller,
  geminiLabellerFromEnv,
  KEY_REFUSED_MESSAGE,
  NO_KEY_MESSAGE,
  REFUSED_MESSAGE,
  REGION_MESSAGE,
} from "./gemini";
import {
  BUSY_RETRY_SECONDS,
  LABEL_TIMEOUT_SECONDS,
  type LabelInput,
  LABELLING_INSTRUCTION,
  MAX_RETRY_SECONDS,
  MAX_SUB_TOPICS,
  MINUTE_LIMIT_RETRY_SECONDS,
  type VideoLabels,
} from "./labeller";

const BASE = "https://gemini.example.com/v1beta";
const KEY = "test-only-gemini-key-ABCDEF0123456789";
const MODEL = "test-model";
const NOW = Date.parse("2026-12-05T12:00:00Z");

function input(id: string): LabelInput {
  return { id, title: `Title of ${id}`, tags: ["a"], description: "An invented description." };
}

const VIDEOS = [input("v1"), input("v2"), input("v3")];

function labels(over: Partial<VideoLabels> = {}): VideoLabels {
  return { genre: "Tech & Apps", subTopics: ["rust", "compilers"], format: "Tutorial", energy: "Deep", summary: "A small compiler.", ...over };
}

/** What the model would write for `id`. */
function entry(id: string, over: Record<string, unknown> = {}) {
  return { id, ...labels(), ...over };
}

/** A 200 answer whose `model_output` step holds `text`, after any `before` steps. */
function answer(text: string, before: unknown[] = []): Response {
  const steps = [...before, { type: "model_output", content: [{ type: "text", text }] }];
  return json({ status: "completed", steps, usage: { total_input_tokens: 111, total_output_tokens: 22 } });
}

function answerWith(entries: unknown[], before: unknown[] = []): Response {
  return answer(JSON.stringify(entries), before);
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
}

function errorAnswer(status: number, code: string, message: string, headers: Record<string, string> = {}): Response {
  return json({ error: { message, code } }, status, headers);
}

interface Call {
  url: string;
  init: RequestInit;
}

/** A timer that never runs by itself: `fire()` runs every callback not yet cancelled. */
function fakeTimer() {
  const timers: { callback: () => void; ms: number; cancelled: boolean }[] = [];
  return {
    timers,
    startTimer(callback: () => void, ms: number) {
      const timer = { callback, ms, cancelled: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
    fire() {
      for (const timer of timers) if (!timer.cancelled) timer.callback();
    },
  };
}

type Reply = Response | Error | ((signal: AbortSignal) => Promise<Response>);

/** A labeller over a `fetch` that gives `reply` to its one call, with every call it saw, the log spies and the timer. */
function setup(reply: Reply, over: { apiKey?: string } = {}) {
  const calls: Call[] = [];
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    if (reply instanceof Error) throw reply;
    if (typeof reply === "function") return reply(init?.signal as AbortSignal);
    return reply;
  }) as typeof fetch;
  const log = { info: vi.fn(), warn: vi.fn() };
  const timer = fakeTimer();
  const labeller = geminiLabeller({
    apiKey: "apiKey" in over ? over.apiKey : KEY,
    model: MODEL,
    base: BASE,
    fetch: fetcher,
    log,
    now: () => NOW,
    startTimer: timer.startTimer,
  });
  return { labeller, calls, log, timer };
}

/** The `retryAfterSeconds` a 503 with this `retry-after` came to (the header left out for `null`). */
async function busyDelay(header: string | null): Promise<number> {
  const headers: Record<string, string> = header === null ? {} : { "retry-after": header };
  const { labeller } = setup(errorAnswer(503, "service_unavailable", "overloaded", headers));
  const result = await labeller.label(VIDEOS);
  expect(result.ok).toBe(false);
  if (result.ok || result.reason !== "busy") throw new Error("not busy");
  return result.retryAfterSeconds;
}

describe("the request", () => {
  it("is the one measured against Gemini: URL, headers and every body field", async () => {
    const { labeller, calls } = setup(answerWith(VIDEOS.map((v) => entry(v.id))));
    await labeller.label(VIDEOS);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${BASE}/interactions`);
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].init.headers).toEqual({
      "Content-Type": "application/json",
      "x-goog-api-key": KEY,
      "Api-Revision": "2026-05-20",
    });
    expect(GEMINI_API_REVISION).toBe("2026-05-20");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      model: MODEL,
      system_instruction: LABELLING_INSTRUCTION,
      input: `Label these 3 videos:\n${JSON.stringify(VIDEOS)}`,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              genre: { type: "string", enum: [...GENRES] },
              format: { type: "string", enum: [...FORMATS] },
              energy: { type: "string", enum: [...ENERGY_LEVELS] },
              subTopics: { type: "array", items: { type: "string" }, maxItems: MAX_SUB_TOPICS },
              summary: { type: "string" },
            },
            required: ["id", "genre", "format", "energy", "subTopics", "summary"],
          },
        },
      },
      generation_config: { thinking_level: "minimal" },
      store: false,
    });
  });

  it("drops a trailing slash from the base", async () => {
    const calls: string[] = [];
    const fetcher = (async (url: string) => {
      calls.push(url);
      return answerWith([entry("v1")]);
    }) as unknown as typeof fetch;
    await geminiLabeller({ apiKey: KEY, model: MODEL, base: `${BASE}//`, fetch: fetcher, log: { info: vi.fn(), warn: vi.fn() } }).label([input("v1")]);
    expect(calls).toEqual([`${BASE}/interactions`]);
  });

  it("is given the abort signal and starts a 90-second timer", async () => {
    const { labeller, calls, timer } = setup(answerWith([entry("v1")]));
    await labeller.label([input("v1")]);
    expect(calls[0].init.signal).toBeInstanceOf(AbortSignal);
    expect(timer.timers.map((t) => t.ms)).toEqual([LABEL_TIMEOUT_SECONDS * 1000]);
  });

  it("is checked first: no videos, too many and a repeated id throw, with no request", async () => {
    const { labeller, calls } = setup(answerWith([]));
    await expect(labeller.label([])).rejects.toThrow("no videos");
    await expect(labeller.label([input("a"), input("a")])).rejects.toThrow("repeated");
    expect(calls).toHaveLength(0);
  });
});

describe("answers with labels", () => {
  it("maps a normal answer for three videos, each through the label rules", async () => {
    const { labeller, log } = setup(answerWith(VIDEOS.map((v, i) => entry(v.id, i === 1 ? { subTopics: ["a", "b", "c", "d"], summary: "  padded  " } : {}))));
    const result = await labeller.label(VIDEOS);
    expect(result).toEqual({
      ok: true,
      labels: new Map([
        ["v1", labels()],
        ["v2", labels({ subTopics: ["a", "b", "c"], summary: "padded" })],
        ["v3", labels()],
      ]),
    });
    expect(log.info).toHaveBeenCalledWith("labelled:", 3, "of", 3, "videos; tokens in", 111, "out", 22);
  });

  it("skips a thought step before the model_output step", async () => {
    const before = [{ type: "thought", summary: [{ type: "text", text: "[]" }] }];
    const { labeller } = setup(answerWith([entry("v1")], before));
    expect(await labeller.label([input("v1")])).toEqual({ ok: true, labels: new Map([["v1", labels()]]) });
  });

  it("leaves out an id the answer has no label for", async () => {
    const { labeller } = setup(answerWith([entry("v1"), entry("v3")]));
    expect(await labeller.label(VIDEOS)).toEqual({
      ok: true,
      labels: new Map([
        ["v1", labels()],
        ["v3", labels()],
      ]),
    });
  });

  it("ignores an id it was not asked for", async () => {
    const { labeller } = setup(answerWith([entry("v1"), entry("stranger"), entry("v2")]));
    const result = await labeller.label([input("v1"), input("v2")]);
    expect(result).toEqual({
      ok: true,
      labels: new Map([
        ["v1", labels()],
        ["v2", labels()],
      ]),
    });
  });

  it("drops one label that is off the lists and keeps the others", async () => {
    const { labeller } = setup(answerWith([entry("v1"), entry("v2", { genre: "Made Up" }), entry("v3")]));
    expect(await labeller.label(VIDEOS)).toEqual({
      ok: true,
      labels: new Map([
        ["v1", labels()],
        ["v3", labels()],
      ]),
    });
  });

  it("keeps the first label of an id the answer repeats", async () => {
    const { labeller } = setup(answerWith([entry("v1"), entry("v1", { genre: "Music" })]));
    expect(await labeller.label([input("v1")])).toEqual({ ok: true, labels: new Map([["v1", labels()]]) });
  });

  it("is unusable when every label is off the lists or for an id not asked", async () => {
    const { labeller } = setup(answerWith([entry("v1", { energy: "Extreme" }), entry("stranger"), 7, null, { id: "v2" }]));
    expect(await labeller.label([input("v1"), input("v2")])).toEqual({ ok: false, reason: "unusable" });
  });

  it("is unusable for an empty array", async () => {
    const { labeller } = setup(answerWith([]));
    expect(await labeller.label(VIDEOS)).toEqual({ ok: false, reason: "unusable" });
  });

  it("is unusable when the text is not JSON (cut short, say)", async () => {
    const { labeller } = setup(answer('[{"id":"v1","genre":"Tech'));
    expect(await labeller.label(VIDEOS)).toEqual({ ok: false, reason: "unusable" });
  });

  it("is unusable when the text is JSON but not an array", async () => {
    const { labeller } = setup(answer(JSON.stringify(entry("v1"))));
    expect(await labeller.label(VIDEOS)).toEqual({ ok: false, reason: "unusable" });
  });

  it("is unusable when no step is a model_output with text", async () => {
    for (const body of [
      { status: "completed", steps: [{ type: "thought", content: [{ type: "text", text: "[]" }] }] },
      { status: "completed", steps: [{ type: "model_output", content: [] }] },
      { status: "completed", steps: [] },
      { status: "completed" },
      [],
    ]) {
      const { labeller } = setup(json(body));
      expect(await labeller.label(VIDEOS)).toEqual({ ok: false, reason: "unusable" });
    }
  });

  it("is unusable when a 200's body is not JSON", async () => {
    const { labeller } = setup(new Response("<html>not json</html>", { status: 200 }));
    expect(await labeller.label(VIDEOS)).toEqual({ ok: false, reason: "unusable" });
  });
});

describe("busy", () => {
  it("is a 503 with a retry-after of 30", async () => {
    const { labeller } = setup(errorAnswer(503, "service_unavailable", "The model is overloaded.", { "retry-after": "30" }));
    expect(await labeller.label(VIDEOS)).toEqual({ ok: false, reason: "busy", retryAfterSeconds: 30 });
  });

  it("is a 503 without one, with the default delay", async () => {
    expect(await busyDelay(null)).toBe(BUSY_RETRY_SECONDS);
  });

  it("raises a retry-after of 0 to 1 second", async () => {
    expect(await busyDelay("0")).toBe(1);
  });

  it("cuts a retry-after of 3600 to 300 seconds", async () => {
    expect(await busyDelay("3600")).toBe(MAX_RETRY_SECONDS);
  });

  it("rounds a retry-after of 37.5 up to 38", async () => {
    expect(await busyDelay("37.5")).toBe(38);
  });

  it("reads an HTTP-date retry-after against the clock", async () => {
    expect(await busyDelay(new Date(NOW + 45_000).toUTCString())).toBe(45);
    expect(await busyDelay(new Date(NOW - 60_000).toUTCString())).toBe(1);
    expect(await busyDelay(new Date(NOW + 3_600_000).toUTCString())).toBe(MAX_RETRY_SECONDS);
  });

  it("falls back to the default delay for a retry-after that makes no sense", async () => {
    expect(await busyDelay("soon")).toBe(BUSY_RETRY_SECONDS);
    expect(await busyDelay("-5")).toBe(BUSY_RETRY_SECONDS);
    expect(await busyDelay("")).toBe(BUSY_RETRY_SECONDS);
  });

  it("is any other 5xx", async () => {
    const { labeller } = setup(errorAnswer(500, "internal", "Something broke."));
    expect(await labeller.label(VIDEOS)).toEqual({ ok: false, reason: "busy", retryAfterSeconds: BUSY_RETRY_SECONDS });
  });

  it("is a 5xx whose body is not JSON", async () => {
    const { labeller } = setup(new Response("Bad Gateway", { status: 502 }));
    expect(await labeller.label(VIDEOS)).toEqual({ ok: false, reason: "busy", retryAfterSeconds: BUSY_RETRY_SECONDS });
  });

  it("is a rejected fetch, which never escapes", async () => {
    const { labeller } = setup(new TypeError("network down"));
    expect(await labeller.label(VIDEOS)).toEqual({ ok: false, reason: "busy", retryAfterSeconds: BUSY_RETRY_SECONDS });
  });

  it("is no answer within the timeout: the timer aborts the request", async () => {
    const { labeller, calls, timer } = setup(
      (signal) =>
        new Promise<Response>((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }),
    );
    const pending = labeller.label(VIDEOS);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect((calls[0].init.signal as AbortSignal).aborted).toBe(false);
    timer.fire();
    expect(await pending).toEqual({ ok: false, reason: "busy", retryAfterSeconds: BUSY_RETRY_SECONDS });
    expect((calls[0].init.signal as AbortSignal).aborted).toBe(true);
  });

  it("is a body that stalls past the timeout", async () => {
    const stalled = (signal: AbortSignal) =>
      Promise.resolve({
        status: 200,
        headers: new Headers(),
        text: () =>
          new Promise<string>((_resolve, reject) => {
            signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
          }),
      } as unknown as Response);
    const { labeller, calls, timer } = setup(stalled);
    const pending = labeller.label(VIDEOS);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    await vi.waitFor(() => expect(timer.timers.length).toBe(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    timer.fire();
    expect(await pending).toEqual({ ok: false, reason: "busy", retryAfterSeconds: BUSY_RETRY_SECONDS });
  });
});

describe("the timer", () => {
  it("is cancelled once an answer has arrived, whatever it was", async () => {
    for (const reply of [answerWith([entry("v1")]), errorAnswer(400, "invalid_request", "bad"), new TypeError("down"), answer("nope")]) {
      const { labeller, timer } = setup(reply);
      await labeller.label([input("v1")]);
      expect(timer.timers).toHaveLength(1);
      expect(timer.timers[0].cancelled).toBe(true);
    }
  });

  it("is not started when the key is missing", async () => {
    const { labeller, timer } = setup(answerWith([]), { apiKey: "" });
    await labeller.label(VIDEOS);
    expect(timer.timers).toHaveLength(0);
  });

  it("is the real setTimeout by default, and is cleared after an answer", async () => {
    vi.useFakeTimers();
    try {
      const fetcher = (async () => answerWith([entry("v1")])) as unknown as typeof fetch;
      const labeller = geminiLabeller({ apiKey: KEY, model: MODEL, base: BASE, fetch: fetcher, log: { info: vi.fn(), warn: vi.fn() } });
      const pending = labeller.label([input("v1")]);
      expect(vi.getTimerCount()).toBe(1);
      await pending;
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("429", () => {
  it("is the daily limit when the message says so", async () => {
    const { labeller } = setup(errorAnswer(429, "resource_exhausted", "You exceeded your daily quota for this model."));
    expect(await labeller.label(VIDEOS)).toEqual({ ok: false, reason: "daily-limit" });
  });

  it("is the daily limit for 'per day', whatever the case", async () => {
    const { labeller } = setup(errorAnswer(429, "resource_exhausted", "Quota exceeded: Requests PER DAY, per model."));
    expect(await labeller.label(VIDEOS)).toEqual({ ok: false, reason: "daily-limit" });
  });

  it("is the minute limit otherwise, with the default delay", async () => {
    const { labeller } = setup(errorAnswer(429, "resource_exhausted", "Resource exhausted. Please try again later."));
    expect(await labeller.label(VIDEOS)).toEqual({ ok: false, reason: "minute-limit", retryAfterSeconds: MINUTE_LIMIT_RETRY_SECONDS });
  });

  it("is the minute limit with the delay it gave, held to the limits", async () => {
    const reply = (retryAfter: string) => errorAnswer(429, "resource_exhausted", "Too many requests.", { "retry-after": retryAfter });
    expect(await setup(reply("12")).labeller.label(VIDEOS)).toEqual({ ok: false, reason: "minute-limit", retryAfterSeconds: 12 });
    expect(await setup(reply("0")).labeller.label(VIDEOS)).toEqual({ ok: false, reason: "minute-limit", retryAfterSeconds: 1 });
    expect(await setup(reply("9999")).labeller.label(VIDEOS)).toEqual({ ok: false, reason: "minute-limit", retryAfterSeconds: MAX_RETRY_SECONDS });
  });

  it("is the minute limit when the body says nothing", async () => {
    const { labeller } = setup(new Response("", { status: 429 }));
    expect(await labeller.label(VIDEOS)).toEqual({ ok: false, reason: "minute-limit", retryAfterSeconds: MINUTE_LIMIT_RETRY_SECONDS });
  });
});

describe("refused", () => {
  it("is a 400 invalid request", async () => {
    const { labeller } = setup(errorAnswer(400, "invalid_request", "Unknown field in the request."));
    expect(await labeller.label(VIDEOS)).toEqual({ ok: false, reason: "refused", message: REFUSED_MESSAGE });
  });

  it("is the location refusal, with its own words", async () => {
    const { labeller } = setup(errorAnswer(400, "invalid_request", "User location is not supported for the API use."));
    expect(await labeller.label(VIDEOS)).toEqual({ ok: false, reason: "refused", message: REGION_MESSAGE });
  });

  it("is a key Google does not accept (a 400 that names the key, or a 401 or 403)", async () => {
    const keyMessage = { ok: false, reason: "refused", message: KEY_REFUSED_MESSAGE };
    expect(await setup(errorAnswer(400, "invalid_request", "API key not valid. Please pass a valid API key.")).labeller.label(VIDEOS)).toEqual(keyMessage);
    expect(await setup(errorAnswer(401, "unauthenticated", "Unauthenticated.")).labeller.label(VIDEOS)).toEqual(keyMessage);
    expect(await setup(errorAnswer(403, "permission_denied", "Denied.")).labeller.label(VIDEOS)).toEqual(keyMessage);
  });

  it("is any other refusal, such as an unknown model, even with a body that is not JSON", async () => {
    expect(await setup(errorAnswer(404, "not_found", "Model not found.")).labeller.label(VIDEOS)).toEqual({ ok: false, reason: "refused", message: REFUSED_MESSAGE });
    expect(await setup(new Response("nope", { status: 418 })).labeller.label(VIDEOS)).toEqual({ ok: false, reason: "refused", message: REFUSED_MESSAGE });
  });

  it.each([undefined, "", "   "])("is a missing or blank key (%j), and makes no request", async (apiKey) => {
    const { labeller, calls } = setup(answerWith([]), { apiKey });
    expect(await labeller.label(VIDEOS)).toEqual({ ok: false, reason: "refused", message: NO_KEY_MESSAGE });
    expect(calls).toHaveLength(0);
  });
});

describe("the key", () => {
  it("is in no result and no log line, even when Google's text repeats it", async () => {
    const cases: Response[] = [
      errorAnswer(400, "invalid_request", `Bad request for key ${KEY} in header`),
      errorAnswer(400, "invalid_request", `API key not valid: ${KEY}`),
      errorAnswer(403, "permission_denied", `key=${KEY}`),
      errorAnswer(429, "resource_exhausted", `quota for ${KEY}`),
      errorAnswer(503, "service_unavailable", `${KEY} overloaded`),
      answer(`not json ${KEY}`),
      answerWith([entry("v1")]),
    ];
    for (const reply of cases) {
      const { labeller, log } = setup(reply);
      const result = await labeller.label(VIDEOS);
      expect(JSON.stringify(result, (_k, v) => (v instanceof Map ? [...v] : v))).not.toContain(KEY);
      expect(JSON.stringify([log.info.mock.calls, log.warn.mock.calls])).not.toContain(KEY);
    }
    const { labeller, log } = setup(new Error(`failed with ${KEY}`));
    expect(JSON.stringify(await labeller.label(VIDEOS))).not.toContain(KEY);
    expect(JSON.stringify([log.info.mock.calls, log.warn.mock.calls])).not.toContain(KEY);
  });

  it("is still logged as a short, scrubbed line when a call is refused", async () => {
    const { labeller, log } = setup(errorAnswer(400, "invalid_request", `Rejected ${KEY} ${"x".repeat(500)}`));
    await labeller.label(VIDEOS);
    expect(log.warn).toHaveBeenCalledTimes(1);
    const [, status, text] = log.warn.mock.calls[0];
    expect(status).toBe(400);
    expect(String(text)).toContain("Rejected [key]");
    expect(String(text).length).toBeLessThanOrEqual(200);
  });

  it("is also kept out of the console by default", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      const fetcher = (async () => errorAnswer(400, "invalid_request", `bad ${KEY}`)) as unknown as typeof fetch;
      const result = await geminiLabeller({ apiKey: KEY, model: MODEL, base: BASE, fetch: fetcher }).label(VIDEOS);
      expect(result).toEqual({ ok: false, reason: "refused", message: REFUSED_MESSAGE });
      expect(warn).toHaveBeenCalled();
      expect(JSON.stringify([warn.mock.calls, info.mock.calls])).not.toContain(KEY);
    } finally {
      warn.mockRestore();
      info.mockRestore();
    }
  });
});

describe("geminiLabellerFromEnv", () => {
  function env(over: Partial<Env>): Env {
    return over as Env;
  }

  /** The URL and the model of the one call a labeller built from `over` makes. */
  async function callFrom(over: Partial<Env>): Promise<{ url: string; model: unknown }> {
    const seen: { url: string; model: unknown }[] = [];
    const fetcher = (async (url: string, init: RequestInit) => {
      seen.push({ url, model: (JSON.parse(String(init.body)) as { model: unknown }).model });
      return answerWith([entry("v1")]);
    }) as unknown as typeof fetch;
    await geminiLabellerFromEnv(env(over), fetcher).label([input("v1")]);
    return seen[0];
  }

  it("uses the model and base from the environment", async () => {
    expect(await callFrom({ GEMINI_API_KEY: KEY, GEMINI_MODEL: "env-model", GEMINI_API_BASE: "http://localhost:4321/gemini" })).toEqual({
      url: "http://localhost:4321/gemini/interactions",
      model: "env-model",
    });
  });

  it("falls back to the default model and base", async () => {
    expect(await callFrom({ GEMINI_API_KEY: KEY, GEMINI_MODEL: " ", GEMINI_API_BASE: "" })).toEqual({
      url: "https://generativelanguage.googleapis.com/v1beta/interactions",
      model: "gemini-3.5-flash-lite",
    });
  });

  it("with no key still gives a labeller, which answers refused and sends nothing", async () => {
    const fetcher = vi.fn() as unknown as typeof fetch;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(await geminiLabellerFromEnv(env({}), fetcher).label(VIDEOS)).toEqual({ ok: false, reason: "refused", message: NO_KEY_MESSAGE });
      expect(fetcher).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});
