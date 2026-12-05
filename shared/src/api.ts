// The API between the app and the Worker (M3, docs/M3/M3.md): the routes, what each one takes and gives back, and
// the one error body they all use. Plain data shapes, constants and two pure validators: no DOM, Node or Workers
// APIs (so no `Request`, `Response` or `Headers` here), and no key or secret name.
//
// Every route but `health` and `auth` needs the session token from `POST /auth`, sent as
// `Authorization: Bearer <sessionToken>` (`SESSION_HEADER`, `SESSION_SCHEME`): a header, not a cookie, because the
// site and the Worker are on different sites. A request without a valid, unexpired token gets the `unauthenticated`
// error. Each account (one Google email) has its own library and log (M3 decision 2 a); the token says whose.
// Bodies, both ways, are JSON (`Content-Type: application/json`). A success is the route's response type with status
// 200; a failure is an `ApiError` with the status `API_ERROR_STATUS` gives its code. An unknown path, or a known
// path with the wrong method, is `not-found`. The Worker answers only the app's own origins (M3.md); a browser on
// any other origin is refused before any of this.
//
// An absent value is an absent property, never `null`, as in `Video` and `ExportPayload`.
import { type ExportPayload, validateExportPayload } from "./export";
import type { ImportSummary, ImportVia } from "./import";
import type { ImportLog } from "./importLog";
import type { Library, Video } from "./video";

/** Every route: its method and path. `video`'s `:id` is a YouTube video id; build the real path with `videoPath`. */
export const API_ROUTES = {
  /** Is the Worker up. No token. Gives `HealthResponse`. */
  health: { method: "GET", path: "/health" },
  /** Sign in. No token. Takes `AuthRequest`, gives `AuthResponse`. */
  auth: { method: "POST", path: "/auth" },
  /** The account's list. Gives `LibraryResponse`. */
  library: { method: "GET", path: "/library" },
  /** Merge a list from the bookmarklet. Takes `ImportRequest`, gives `ImportResponse`. */
  import: { method: "POST", path: "/import" },
  /** One enrichment pass. No body. Gives `EnrichResponse`. */
  enrich: { method: "POST", path: "/enrich" },
  /** One labelling pass (M4). No body. Gives `ClassifyResponse`. */
  classify: { method: "POST", path: "/classify" },
  /** Mark one video watched or hidden, or undo it. Takes `VideoPatch`, gives `VideoPatchResponse`. */
  video: { method: "PATCH", path: "/video/:id" },
  /** The account's import log. Gives `LogResponse`. */
  log: { method: "GET", path: "/log" },
} as const;

export type ApiRoute = keyof typeof API_ROUTES;

/** The path of `PATCH /video/:id` for one video id. */
export function videoPath(id: string): string {
  return API_ROUTES.video.path.replace(":id", encodeURIComponent(id));
}

/** The header the session token travels in, on every route but `health` and `auth`. */
export const SESSION_HEADER = "Authorization";

/** The header's value is this scheme, a space, then the token: `Bearer <sessionToken>`. */
export const SESSION_SCHEME = "Bearer";

/** `GET /health`. */
export interface HealthResponse {
  ok: true;
}

/** `POST /auth`. */
export interface AuthRequest {
  /**
   * The `credential` Google's sign-in button (Google Identity Services) hands the page: a Google ID token (a JWT).
   * The Worker checks its signature against Google's published keys, that it was issued for this app's Client ID and
   * has not expired, and that its verified email is on the allowlist. A token that fails any check but the allowlist
   * is `unauthenticated`; an email not on the allowlist is `not-allowed`. A body with no string `credential` is
   * `invalid-request`; when Google's published keys cannot be fetched the answer is `internal` (the fault is not the
   * user's).
   */
  credential: string;
}

/** `POST /auth` on success: the Worker's own session, which the app keeps in local storage. */
export interface AuthResponse {
  /** Opaque to the app: sent back as `Authorization: Bearer <sessionToken>`. Valid for 30 days. */
  sessionToken: string;
  /** When the session token stops being accepted. After it, the app signs in again. */
  expiresAt: string;
  /** The signed-in Google account's email, as the token gave it; shown by the app. */
  email: string;
}

/** `GET /library`. */
export interface LibraryResponse {
  /**
   * The account's library: `videos`, `updatedAt` and `lastImportedAt`, with each video as stored (YouTube's details
   * that go onto `Video`, `enrichment`, `watched`, `hidden`). Never `archive`: the Worker keeps it and the app never
   * shows it. Absent when the account has never imported (the app then shows its empty state, not the sample).
   */
  library?: Library;
  /** Videos on the list without `enrichment`: what `POST /enrich` still has to fetch. 0 when `library` is absent. */
  awaitingEnrichment: number;
  /**
   * Videos on the list waiting for labels (`isAwaitingClassification`: `enrichment` "found", no `classification`
   * under the current `LABELS_VERSION`):
   * what `POST /classify` still has to label. 0 when `library` is absent. The app does not trust this count to start
   * labelling: it decides from the videos themselves (`isAwaitingClassification`), because the count can be out of
   * date (0) for a list stored before the genre list last changed, until the next pass writes the list. A video that
   * is `unavailable` is not counted (it waits again if it comes back).
   */
  awaitingClassification: number;
}

/** `POST /import`. The app validates the payload before sending; the Worker validates it again (`validateImportRequest`). */
export interface ImportRequest {
  /** The bookmarklet's list, exactly as it reached the app. */
  payload: ExportPayload;
  /** How it reached the app; recorded in the log entry. */
  via: ImportVia;
}

/**
 * `POST /import` on success. The Worker has merged the payload with the stored library (`mergeImport`, with the
 * time it received it as `importedAt`), saved it, and appended the log entry (`appendImportLogEntry`). Nothing is
 * fetched from YouTube here: the app runs `POST /enrich` next while `awaitingEnrichment` is above 0.
 */
export interface ImportResponse {
  /** The merged library, as `LibraryResponse.library` describes it. */
  library: Library;
  /** The numbers the app's import summary shows. */
  summary: ImportSummary;
  /** True for the account's first import (nothing was stored): the summary is worded for a first list. */
  first: boolean;
  /** As in `LibraryResponse`. */
  awaitingEnrichment: number;
  /** As in `LibraryResponse`: what is already waiting, before the new videos' details are fetched. */
  awaitingClassification: number;
}

/**
 * `POST /enrich` on success: one pass, which asks YouTube about as many waiting videos as one Worker request may
 * (a few thousand at most). Each handled video gets `enrichment` "found", with `uploadedAt`, `viewCount` and (when
 * it had none) `lengthSeconds`, or "not-found" with `unavailable`.
 *
 * The app's loop: after an import, or on opening with `awaitingEnrichment` above 0, call `POST /enrich`; replace
 * each of `videos` in its copy by id; show "Getting details: <done> of <total>"; call again while `remaining` is
 * above 0. Stop at the first error (show it; retrying is the user's choice). A pass with `handled` 0 while
 * `remaining` is above 0 is an error to show (the Worker is making no progress), never a reason to loop for ever.
 * The Worker answers `handled` 0 and `remaining` 0 when nothing waits.
 */
export interface EnrichResponse {
  /** Videos this pass asked YouTube about and settled ("found" or "not-found"). */
  handled: number;
  /** Videos on the list still without `enrichment` after this pass. */
  remaining: number;
  /** Every video this pass changed, as now stored, in list order; the app swaps each in by id. */
  videos: Video[];
  /**
   * As in `LibraryResponse`, after this pass: the videos it found join the count. When `remaining` reaches 0 the app
   * runs `POST /classify` while this is above 0.
   */
  awaitingClassification: number;
}

/** At least this long between the starts of two `POST /classify` passes (`ClassifyResponse`). */
export const CLASSIFY_PASS_GAP_SECONDS = 5;

/**
 * How many `retry` answers in a row the app follows, of either reason, before it stops and says labelling continues
 * later. A pass that labels something (`more`) starts the count again.
 */
export const CLASSIFY_RETRIES = 3;

/**
 * What the app does after a `POST /classify` pass (`ClassifyResponse.next`). Exactly one of:
 * - `more`: the pass labelled videos (or another device did: `handled` 0 with `videos` filled) and more wait. Ask again, no sooner than `CLASSIFY_PASS_GAP_SECONDS` after
 *   this pass started. It also starts the count of `retry` answers in a row again. A pass whose answer was unusable
 *   twice (the labeller asked once more inside the same request) marks that call's videos "failed" and answers
 *   `more` (or `finished` when none remain), so a pass always makes progress.
 * - `finished`: nothing waits (`remaining` is 0). Stop.
 * - `retry`: the labeller did not answer this pass and nothing was changed; ask again after `afterSeconds` (always
 *   given, whole seconds from 1 to 300: the labeller's own delay rounded up and kept in that range, else 30 s for
 *   `busy` and 60 s for `minute-limit`). `busy`: the labeller is overloaded, unreachable or too slow. `minute-limit`:
 *   the per-minute limit was reached. The app follows at most `CLASSIFY_RETRIES` `retry` answers in a row, of either
 *   reason; after the last it stops and says labelling continues later (the videos still wait; the next opening of
 *   the app tries again).
 * - `daily-limit`: the day's limit of calls is used up and nothing was changed. Stop and say labelling continues
 *   tomorrow (the day resets at midnight Pacific time). The app stores no date: the next opening, the same day or
 *   later, just starts labelling again, and gets this answer again until the limit has reset. This is not an error
 *   to the user.
 */
export type ClassifyNext =
  | { action: "more" }
  | { action: "finished" }
  | { action: "retry"; reason: "busy" | "minute-limit"; afterSeconds: number }
  | { action: "daily-limit" };

/**
 * `POST /classify` on success: one labelling pass, which sends at most one call of up to 100 waiting videos
 * (`isAwaitingClassification`, in list order) to the labeller, with each video's title, channel, YouTube category,
 * tags and the first 500 characters of its description. Each video the labeller answered for gets
 * `classification` "done" with `genre`, `subTopics`, `format`, `energy` and `summary`; each it left out, or gave a
 * label off the lists, gets "failed". A pass the labeller did not answer (`retry`, `daily-limit`) changes nothing:
 * its videos stay waiting, never "failed".
 *
 * The app's loop: after enrichment ends with `awaitingClassification` above 0, or on opening with it above 0 (and
 * nothing waiting for details), call `POST /classify`; replace each of `videos` in its copy by id; show
 * "Labelling: <done> of <total>", worked out from its list and not counted pass by pass: done is the videos with a
 * `classification` that would otherwise be waiting (`enrichment` "found" and not `unavailable`), total is done plus
 * the videos still waiting (`isAwaitingClassification`); then do what `next` says. One pass at a time: the next is asked for only when the
 * last has answered, and never sooner than `CLASSIFY_PASS_GAP_SECONDS` after the last one started (this keeps the
 * free limit of 15 calls a minute; two devices labelling at once stay under it). Stop at the first error (show it;
 * retrying is the user's choice). A `more` with `handled` 0 and `videos` empty is an error to show (the Worker is
 * making no progress), never a reason to loop for ever. A `more` with `handled` 0 but `videos` filled is ordinary:
 * another device labelled this call's videos first, and `videos` are them as now stored. The Worker answers
 * `handled` 0, `remaining` 0 and `finished` when nothing waits.
 */
export interface ClassifyResponse {
  /** Videos this pass settled ("done" or "failed"). 0 for `retry` and `daily-limit`. */
  handled: number;
  /** Videos on the list still waiting for labels after this pass. */
  remaining: number;
  /**
   * Every video this pass changed, as now stored, in list order; the app swaps each in by id. Empty when none. When
   * the pass settled nothing because another device labelled the call's videos first, those still on the list, as
   * now stored.
   */
  videos: Video[];
  /** What the app does next. */
  next: ClassifyNext;
}

/**
 * `PATCH /video/:id`: what to set. At least one of the two; an absent one is left as it is. Applies to a video on
 * the list; an id that is not on it (never imported, or only in the archive) is `not-found`.
 */
export interface VideoPatch {
  watched?: boolean;
  hidden?: boolean;
}

/** `PATCH /video/:id` on success: the video as now stored. */
export type VideoPatchResponse = Video;

/**
 * `GET /log`: the account's import log, in the shape the download already has, oldest entry first; an account that
 * has never imported gets an empty log (`emptyImportLog()`). Each logged video carries the `LOGGED_DETAIL_FIELDS`
 * known for it when the log is read. The app saves it as a file with `serialiseImportLog`.
 */
export type LogResponse = ImportLog;

/** The machine-readable reason a request failed. */
export const API_ERROR_CODES = [
  "unauthenticated",
  "not-allowed",
  "invalid-request",
  "not-found",
  "rate-limited",
  "youtube-unavailable",
  "labelling-unavailable",
  "internal",
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

/** The HTTP status each error code travels with. */
export const API_ERROR_STATUS = {
  /** No session token, or one that is malformed, forged or expired; or a Google credential that fails its checks. The app signs in again. */
  unauthenticated: 401,
  /** A genuine Google account that is not on the allowlist. The app says this account has no access and stays on the sample. */
  "not-allowed": 403,
  /** A body that is not JSON or that a validator refused (`reasons` says why), e.g. a list `validateExportPayload` refuses. */
  "invalid-request": 400,
  /** The video is not on the list (`PATCH /video/:id`), or no such route. */
  "not-found": 404,
  /** Too many requests from this account in a short time; try again later. */
  "rate-limited": 429,
  /** YouTube could not be reached, failed, or its daily quota is used up; the message says which. Nothing was changed. */
  "youtube-unavailable": 503,
  /**
   * `POST /classify` only: the labeller refused the pass in a way waiting will not fix (a refused request, a missing
   * or refused key, a region it does not serve); the message says so in plain words. Nothing was changed and the
   * videos still wait. Busy and limits are not errors: they are `ClassifyResponse.next`; an unusable answer is
   * neither: the pass asks once more and then marks the videos "failed".
   */
  "labelling-unavailable": 503,
  /** Anything else that went wrong on the Worker. */
  internal: 500,
} as const satisfies Record<ApiErrorCode, number>;

/** The body of every failed request, on every route. */
export interface ApiError {
  code: ApiErrorCode;
  /** Plain words for the user, e.g. "This Google account has no access." Never a stack trace or a secret. */
  message: string;
  /** For `invalid-request`: every problem found, as the validator words them. Absent for every other code. */
  reasons?: string[];
}

/** `validateImportRequest`'s answer: the typed request, or every reason it was refused. */
export type ImportRequestCheck = { ok: true; request: ImportRequest } | { ok: false; reasons: string[] };

/**
 * Checks a `POST /import` body. `payload` must pass `validateExportPayload` (its reasons are passed on as they are,
 * so the user reads the same words the app's own check gives) and `via` must be "tab" or "paste". Unknown extra
 * properties are dropped, at both levels.
 */
export function validateImportRequest(value: unknown): ImportRequestCheck {
  if (!isRecord(value)) return { ok: false, reasons: ["request: not an object"] };
  const reasons: string[] = [];
  const payload = validateExportPayload(value.payload);
  if (!payload.ok) reasons.push(...payload.reasons);
  const via = value.via;
  if (via !== "tab" && via !== "paste") reasons.push('via: not "tab" or "paste"');
  if (!payload.ok || reasons.length > 0) return { ok: false, reasons };
  return { ok: true, request: { payload: payload.payload, via: via as ImportVia } };
}

/** `validateVideoPatch`'s answer: the typed patch, or every reason it was refused. */
export type VideoPatchCheck = { ok: true; patch: VideoPatch } | { ok: false; reasons: string[] };

/**
 * Checks a `PATCH /video/:id` body: an object with `watched` and `hidden` each true or false when present, and at
 * least one of them present. Unknown extra properties are dropped.
 */
export function validateVideoPatch(value: unknown): VideoPatchCheck {
  if (!isRecord(value)) return { ok: false, reasons: ["patch: not an object"] };
  const reasons: string[] = [];
  const patch: VideoPatch = {};
  for (const field of ["watched", "hidden"] as const) {
    const given = value[field];
    if (given === undefined) continue;
    if (typeof given === "boolean") patch[field] = given;
    else reasons.push(`${field}: not true or false`);
  }
  if (reasons.length === 0 && Object.keys(patch).length === 0) reasons.push("patch: neither watched nor hidden");
  return reasons.length > 0 ? { ok: false, reasons } : { ok: true, patch };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
