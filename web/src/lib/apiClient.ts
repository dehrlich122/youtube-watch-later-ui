// The one function every request to the Worker goes through (M3). Never throws: a failure is an `ApiError` value,
// worded for a person. The session token goes only into the request's header, and is never logged or returned.
import { API_ERROR_CODES, API_ROUTES, type ApiError, type ApiRoute, SESSION_HEADER, SESSION_SCHEME, videoPath } from "shared";
import { isRecord } from "./storage";

export type ApiResult<T> = { ok: true; value: T } | { ok: false; status: number; error: ApiError };

export interface ApiCall {
  /** The Worker's address, e.g. "https://worker.example.com" (a trailing slash is fine). */
  baseUrl: string;
  route: ApiRoute;
  /** The video id, for the `video` route. */
  videoId?: string;
  /** Sent as JSON. */
  body?: unknown;
  /** The session token, for every route but `health` and `auth`. */
  token?: string;
  fetch: typeof fetch;
}

function internal(message: string, status: number): ApiResult<never> {
  return { ok: false, status, error: { code: "internal", message } };
}

function isApiError(value: unknown): value is ApiError {
  return (
    isRecord(value) &&
    typeof value.code === "string" &&
    (API_ERROR_CODES as readonly string[]).includes(value.code) &&
    typeof value.message === "string"
  );
}

export async function callApi<T>(call: ApiCall): Promise<ApiResult<T>> {
  const { method, path } = API_ROUTES[call.route];
  const url = call.baseUrl.replace(/\/+$/, "") + (call.route === "video" ? videoPath(call.videoId ?? "") : path);
  const headers: Record<string, string> = {};
  if (call.body !== undefined) headers["Content-Type"] = "application/json";
  if (call.token !== undefined) headers[SESSION_HEADER] = `${SESSION_SCHEME} ${call.token}`;
  const doFetch = call.fetch;
  let response: Response;
  try {
    response = await doFetch(url, {
      method,
      headers,
      body: call.body === undefined ? undefined : JSON.stringify(call.body),
    });
  } catch {
    return internal("Could not reach the server. Check your connection and try again.", 0);
  }
  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    return internal("The server answered in a way this app could not read. Try again in a moment.", response.status);
  }
  if (response.status === 200) return { ok: true, value: parsed as T };
  if (isApiError(parsed)) return { ok: false, status: response.status, error: parsed };
  return internal("The server answered with an error this app could not read. Try again in a moment.", response.status);
}
