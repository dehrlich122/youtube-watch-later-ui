// The M3-0a contract: every route, error code and status the Worker and the app build on, the two validators, and
// the M3 fields on `Video`. Invented data only.
import { describe, expect, it } from "vitest";
import {
  API_ERROR_CODES,
  API_ERROR_STATUS,
  API_ROUTES,
  type ApiError,
  type ApiRoute,
  type AuthRequest,
  type AuthResponse,
  type EnrichResponse,
  type HealthResponse,
  type ImportResponse,
  type LibraryResponse,
  type LogResponse,
  SESSION_HEADER,
  SESSION_SCHEME,
  validateImportRequest,
  validateVideoPatch,
  type VideoPatchResponse,
  videoPath,
} from "./api";
import { payloadOf } from "./importTestBuilders";
import type { Video } from "./video";
import { LOGGED_DETAIL_FIELDS, VIDEO_DETAIL_FIELDS, type YouTubeDetails } from "./youtube";

describe("the routes", () => {
  it("has every route with its method and path", () => {
    expect(Object.fromEntries(Object.entries(API_ROUTES).map(([name, r]) => [name, `${r.method} ${r.path}`]))).toEqual({
      health: "GET /health",
      auth: "POST /auth",
      library: "GET /library",
      import: "POST /import",
      enrich: "POST /enrich",
      video: "PATCH /video/:id",
      log: "GET /log",
    } satisfies Record<ApiRoute, string>);
  });

  it("builds a video's path and sends the token as a Bearer header", () => {
    expect(videoPath("aaaaaaaaa-1")).toBe("/video/aaaaaaaaa-1");
    expect(`${SESSION_HEADER}: ${SESSION_SCHEME} t`).toBe("Authorization: Bearer t");
  });
});

describe("the error codes", () => {
  it("gives each code exactly one status, and no code twice", () => {
    expect(Object.keys(API_ERROR_STATUS).sort()).toEqual([...API_ERROR_CODES].sort());
    expect(new Set(API_ERROR_CODES).size).toBe(API_ERROR_CODES.length);
    for (const code of API_ERROR_CODES) expect(API_ERROR_STATUS[code]).toBeGreaterThanOrEqual(400);
    expect(API_ERROR_STATUS).toMatchObject({ unauthenticated: 401, "not-allowed": 403, "invalid-request": 400, "not-found": 404, "rate-limited": 429, "youtube-unavailable": 503, internal: 500 });
  });
});

describe("validateImportRequest", () => {
  const payload = payloadOf([{ id: "aaaaaaaaaa1" }]);

  it("accepts a payload and how it came, and drops unknown properties", () => {
    expect(validateImportRequest({ payload, via: "paste", extra: 1 })).toEqual({ ok: true, request: { payload, via: "paste" } });
  });

  it.each([
    ["not an object", [], ["request: not an object"]],
    ["a bad via", { payload, via: "post" }, ['via: not "tab" or "paste"']],
    ["no payload", { via: "tab" }, ["payload: not an object"]],
    ["a payload the export validator refuses, with its reasons as they are", { payload: { ...payload, version: 2 }, via: "tab" }, ["version: expected 1"]],
  ])("refuses %s", (_name, value, reasons) => {
    expect(validateImportRequest(value)).toEqual({ ok: false, reasons });
  });
});

describe("validateVideoPatch", () => {
  it("accepts watched, hidden or both, and drops unknown properties", () => {
    expect(validateVideoPatch({ watched: true, other: "x" })).toEqual({ ok: true, patch: { watched: true } });
    expect(validateVideoPatch({ watched: false, hidden: true })).toEqual({ ok: true, patch: { watched: false, hidden: true } });
  });

  it.each([
    ["not an object", null, ["patch: not an object"]],
    ["neither field", { genre: "Music" }, ["patch: neither watched nor hidden"]],
    ["a field that is not a boolean", { watched: "yes", hidden: 1 }, ["watched: not true or false", "hidden: not true or false"]],
  ])("refuses %s", (_name, value, reasons) => {
    expect(validateVideoPatch(value)).toEqual({ ok: false, reasons });
  });
});

describe("the M3 types", () => {
  it("keeps a bare M2 video legal, and adds the enrichment state as optional", () => {
    const bare = { id: "aaaaaaaaaa1", title: "Invented", firstSeenAt: "2026-11-30T10:00:00.000Z", watched: false, hidden: false } satisfies Video;
    const found: Video = { ...bare, enrichment: "found", uploadedAt: "2020-01-01T00:00:00.000Z", viewCount: 3 };
    expect(found.enrichment).toBe("found");
    expect(VIDEO_DETAIL_FIELDS).toEqual(["uploadedAt", "viewCount"]);
    expect(LOGGED_DETAIL_FIELDS).not.toContain("description");
  });

  it("declares every request and response shape", () => {
    const types: [ApiError, AuthRequest, AuthResponse, EnrichResponse, HealthResponse, ImportResponse, LibraryResponse, LogResponse, VideoPatchResponse, YouTubeDetails] | null = null;
    expect(types).toBeNull();
  });
});
