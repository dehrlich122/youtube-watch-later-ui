// The real labeller (M4): `Labeller` (labeller.ts) over Google's Gemini Interactions API. The request and the
// answer's shape were measured on the deployed Worker; which outcome each answer maps to is written on `LabelResult`.
//
// Nothing here reads the environment or the global `fetch` except through `geminiLabellerFromEnv`, so a test gives
// the client its own `fetch`, clock and timer. The key goes in one request header and nowhere else: not in a log
// line, a `refused` message or an error.
import { ENERGY_LEVELS, FORMATS, GENRES } from "shared";
import { DEFAULT_GEMINI_API_BASE, DEFAULT_GEMINI_MODEL, type Env } from "./env";
import {
  assertLabellable,
  BUSY_RETRY_SECONDS,
  LABEL_TIMEOUT_SECONDS,
  LABELLING_INSTRUCTION,
  type LabelInput,
  type Labeller,
  type LabelResult,
  MAX_RETRY_SECONDS,
  MAX_SUB_TOPICS,
  MIN_RETRY_SECONDS,
  MINUTE_LIMIT_RETRY_SECONDS,
  toVideoLabels,
  type VideoLabels,
} from "./labeller";

/** The API revision every call asks for (the `Api-Revision` header). */
export const GEMINI_API_REVISION = "2026-05-20";

/** The plain words a `refused` answer carries. Never the key, and never Google's own error text. */
export const NO_KEY_MESSAGE = "Labelling is not set up: the app has no Gemini key.";
export const KEY_REFUSED_MESSAGE = "Gemini refused the app's key.";
export const REGION_MESSAGE = "Gemini is not available in the region this app's server runs in.";
export const REFUSED_MESSAGE = "Gemini refused the labelling request.";

/** The longest piece of Google's own error text that goes into a log line. */
const LOGGED_ERROR_CHARS = 200;

export interface GeminiConfig {
  /** The Gemini key (`Env.GEMINI_API_KEY`); missing or blank means every call is `refused` without a request. */
  apiKey: string | undefined;
  model: string;
  /** The API base address, e.g. ".../v1beta"; the client appends "/interactions". */
  base: string;
  /** `fetch` for the calls: the global one in the Worker, a stand-in in tests. */
  fetch: typeof fetch;
  /** Where usage and failures are logged (`wrangler tail`); the console unless a test gives its own. */
  log?: Pick<Console, "info" | "warn">;
  /** The current time in milliseconds, for an HTTP-date `retry-after`; `Date.now` unless a test gives its own. */
  now?: () => number;
  /** Calls `callback` after `ms` and returns a function that cancels it; `setTimeout` unless a test gives its own. */
  startTimer?: (callback: () => void, ms: number) => () => void;
}

/** The labeller over `config`. Nothing is sent until a call is made. */
export function geminiLabeller(config: GeminiConfig): Labeller {
  const base = config.base.replace(/\/+$/, "");
  const apiKey = (config.apiKey ?? "").trim();
  // Called as a bare function, not as `config.fetch(...)`: the Workers `fetch` refuses a foreign `this`.
  const fetcher = config.fetch;
  const log = config.log ?? console;
  const now = config.now ?? Date.now;
  const startTimer = config.startTimer ?? defaultTimer;

  /** `text` with every trace of the key cut out; for what goes into a log line. */
  const scrub = (text: string): string => (apiKey === "" ? text : text.split(apiKey).join("[key]"));

  return {
    async label(videos) {
      assertLabellable(videos);
      if (apiKey === "") {
        log.warn("labelling refused: no key");
        return { ok: false, reason: "refused", message: NO_KEY_MESSAGE };
      }
      const asked = new Set(videos.map((video) => video.id));
      const controller = new AbortController();
      const stopTimer = startTimer(() => controller.abort(), LABEL_TIMEOUT_SECONDS * 1000);
      try {
        const response = await fetcher(`${base}/interactions`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey, "Api-Revision": GEMINI_API_REVISION },
          body: JSON.stringify(requestBody(config.model, videos)),
          signal: controller.signal,
        });
        // The body is read before the timer stops: a stalled body is a missing answer too.
        const text = await response.text();
        const failure = failureOf(response, text, now());
        if (failure !== null) {
          if (failure.reason === "refused") {
            log.warn("labelling refused:", response.status, scrub(errorOf(text).text).slice(0, LOGGED_ERROR_CHARS));
          } else {
            log.warn("labelling not done:", failure.reason, response.status);
          }
          return failure;
        }
        return labelsOf(text, asked, log);
      } catch {
        // A network failure, or the timer's abort (also while the body was being read).
        log.warn("labelling not done: busy, no answer");
        return { ok: false, reason: "busy", retryAfterSeconds: BUSY_RETRY_SECONDS };
      } finally {
        stopTimer();
      }
    },
  };
}

/** The labeller the deployed Worker uses: `env`'s key, with the default model and base when those are not set. */
export function geminiLabellerFromEnv(env: Env, fetcher: typeof fetch): Labeller {
  return geminiLabeller({
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL,
    base: env.GEMINI_API_BASE?.trim() || DEFAULT_GEMINI_API_BASE,
    fetch: fetcher,
  });
}

function defaultTimer(callback: () => void, ms: number): () => void {
  const handle = setTimeout(callback, ms);
  return () => clearTimeout(handle);
}

/** The JSON body of a call: the instruction, the videos, and the shape the answer must have. */
function requestBody(model: string, videos: readonly LabelInput[]): unknown {
  return {
    model,
    system_instruction: LABELLING_INSTRUCTION,
    input: `Label these ${videos.length} videos:\n${JSON.stringify(videos)}`,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string" },
            genre: { type: "string", enum: GENRES },
            format: { type: "string", enum: FORMATS },
            energy: { type: "string", enum: ENERGY_LEVELS },
            subTopics: { type: "array", items: { type: "string" }, maxItems: MAX_SUB_TOPICS },
            summary: { type: "string" },
          },
          required: ["id", "genre", "format", "energy", "subTopics", "summary"],
        },
      },
    },
    generation_config: { thinking_level: "minimal" },
    store: false,
  };
}

/** A `LabelResult` that labelled nothing. */
type Failure = Extract<LabelResult, { ok: false }>;

/** The outcome of a response that is not an answer (a non-2xx status), or null for one that is. */
function failureOf(response: Response, body: string, nowMs: number): Failure | null {
  const status = response.status;
  if (status >= 200 && status < 300) return null;
  if (status === 429) {
    return isDailyLimit(errorOf(body).text)
      ? { ok: false, reason: "daily-limit" }
      : {
          ok: false,
          reason: "minute-limit",
          retryAfterSeconds: retryDelay(response.headers.get("retry-after"), nowMs, MINUTE_LIMIT_RETRY_SECONDS),
        };
  }
  if (status >= 500) {
    return { ok: false, reason: "busy", retryAfterSeconds: retryDelay(response.headers.get("retry-after"), nowMs, BUSY_RETRY_SECONDS) };
  }
  const { text } = errorOf(body);
  if (/user location is not supported/i.test(text)) return { ok: false, reason: "refused", message: REGION_MESSAGE };
  if (status === 401 || status === 403 || /api key/i.test(text)) return { ok: false, reason: "refused", message: KEY_REFUSED_MESSAGE };
  return { ok: false, reason: "refused", message: REFUSED_MESSAGE };
}

/**
 * Whether a 429's message says the day's calls are used up. This is our reading of Google's docs (a 429 is
 * `RESOURCE_EXHAUSTED`; its text names the quota that ran out), not something a real answer has shown: correct it
 * when one is seen. Any other 429 is taken as the per-minute limit.
 */
function isDailyLimit(message: string): boolean {
  return /daily|per day/i.test(message);
}

/** Google's error text (`{ error: { message } }`), or "" when the body is not that. */
function errorOf(body: string): { text: string } {
  try {
    const parsed: unknown = JSON.parse(body);
    const error = isRecord(parsed) ? parsed.error : undefined;
    return { text: isRecord(error) && typeof error.message === "string" ? error.message : "" };
  } catch {
    return { text: "" };
  }
}

/**
 * A `retry-after` header (whole or fractional seconds, or an HTTP date) as whole seconds, rounded up and held between
 * `MIN_RETRY_SECONDS` and `MAX_RETRY_SECONDS`; `fallback` when it is absent or makes no sense.
 */
function retryDelay(header: string | null, nowMs: number, fallback: number): number {
  const value = header?.trim() ?? "";
  let seconds: number;
  if (/^\d+(\.\d+)?$/.test(value)) seconds = Number(value);
  else if (/[a-z]/i.test(value) && !Number.isNaN(Date.parse(value))) seconds = (Date.parse(value) - nowMs) / 1000;
  else return fallback;
  return Math.min(MAX_RETRY_SECONDS, Math.max(MIN_RETRY_SECONDS, Math.ceil(seconds)));
}

/** A 2xx answer's labels, or `unusable` when there is no text, it is not a JSON array, or no element is a label for an asked id. */
function labelsOf(body: string, asked: ReadonlySet<string>, log: Pick<Console, "info" | "warn">): LabelResult {
  let answer: unknown;
  try {
    answer = JSON.parse(body);
  } catch {
    return unusable(log, "the answer is not JSON");
  }
  const text = modelText(answer);
  if (text === "") return unusable(log, "the answer has no text");
  let items: unknown;
  try {
    items = JSON.parse(text);
  } catch {
    return unusable(log, "the text is not JSON");
  }
  if (!Array.isArray(items)) return unusable(log, "the text is not an array");
  const labels = new Map<string, VideoLabels>();
  for (const item of items) {
    if (!isRecord(item) || typeof item.id !== "string" || !asked.has(item.id) || labels.has(item.id)) continue;
    const label = toVideoLabels(item);
    if (label !== null) labels.set(item.id, label);
  }
  if (labels.size === 0) return unusable(log, "no usable label");
  const usage = isRecord(answer) && isRecord(answer.usage) ? answer.usage : {};
  log.info("labelled:", labels.size, "of", asked.size, "videos; tokens in", usage.total_input_tokens, "out", usage.total_output_tokens);
  return { ok: true, labels };
}

function unusable(log: Pick<Console, "warn">, why: string): Failure {
  log.warn("labelling unusable:", why);
  return { ok: false, reason: "unusable" };
}

/** The text of every `model_output` step's text parts, in order ("" when there is none); `thought` steps are skipped. */
function modelText(answer: unknown): string {
  if (!isRecord(answer) || !Array.isArray(answer.steps)) return "";
  const parts: string[] = [];
  for (const step of answer.steps) {
    if (!isRecord(step) || step.type !== "model_output" || !Array.isArray(step.content)) continue;
    for (const part of step.content) {
      if (isRecord(part) && part.type === "text" && typeof part.text === "string") parts.push(part.text);
    }
  }
  return parts.join("").trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
