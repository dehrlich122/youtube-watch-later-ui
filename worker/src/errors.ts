// Every response the Worker sends is built here: a route's JSON answer, or the one `ApiError` body with the status
// `API_ERROR_STATUS` gives its code (shared/src/api.ts). Handlers never build an error response any other way.
import { API_ERROR_STATUS, type ApiError, type ApiErrorCode } from "shared";

/** The words each code carries when the caller gives none. Plain words for the user; never a detail of the failure. */
const DEFAULT_MESSAGES: Record<ApiErrorCode, string> = {
  unauthenticated: "Please sign in again.",
  "not-allowed": "This Google account has no access.",
  "invalid-request": "The request could not be read.",
  "not-found": "Not found.",
  "rate-limited": "Too many requests. Please try again in a minute.",
  "youtube-unavailable": "YouTube could not be reached. Please try again later.",
  internal: "Something went wrong on the server.",
};

/**
 * The `ApiError` response for `code`: status from `API_ERROR_STATUS`, body `{ code, message, reasons? }` as JSON.
 * `reasons` is kept only for `invalid-request` (the API says it is absent for every other code).
 */
export function errorResponse(code: ApiErrorCode, message = DEFAULT_MESSAGES[code], reasons?: string[]): Response {
  const body: ApiError = { code, message };
  if (code === "invalid-request" && reasons !== undefined) body.reasons = reasons;
  return Response.json(body, { status: API_ERROR_STATUS[code] });
}

/** A route's answer: `body` as JSON with status 200. */
export function jsonResponse(body: unknown): Response {
  return Response.json(body, { status: 200 });
}

/** The answer of a route whose package has not been built yet: `internal`, naming the package. */
export function notBuilt(packageId: string): Response {
  return errorResponse("internal", `Not built yet (${packageId}).`);
}

/** The error a sign-in function throws until `M3-1` builds it; the router turns it into `internal`. */
export class NotBuiltError extends Error {
  constructor(packageId: string) {
    super(`Not built yet (${packageId}).`);
    this.name = "NotBuiltError";
  }
}
