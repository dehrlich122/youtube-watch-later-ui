// The M3-0 contract of the Worker: every function the packages after it fill in exists with its final name, and every
// constant nothing calls yet has its settled value. Importing them here is also what keeps `knip` quiet about them
// until their packages use them (no file or folder is on knip's ignore list). Behaviour tests live beside each module.
import { describe, expect, it } from "vitest";
import * as auth from "./auth";
import type { CredentialCheck, CredentialRefusal, GoogleConfig } from "./auth";
import * as cors from "./cors";
import * as enrich from "./enrich";
import * as library from "./library";
import * as log from "./log";
import * as session from "./session";
import type { IssuedSession, SessionRefusal } from "./session";
import * as youtube from "./youtube";
import type { YouTubeFetch } from "./youtube";

describe("the stubs the next packages fill in", () => {
  it("M3-1 (sign-in): cors, session and auth", () => {
    for (const fn of [
      cors.corsHeaders,
      session.issueSessionToken,
      session.readSessionToken,
      auth.verifyGoogleCredential,
      auth.isAllowedEmail,
      auth.handleAuth,
    ]) {
      expect(typeof fn).toBe("function");
    }
    expect(session.SESSION_DAYS).toBe(30);
    expect(cors.PREFLIGHT_MAX_AGE_SECONDS).toBe(86_400);
  });

  it("M3-2 (the list's routes): library, import, video and log", () => {
    for (const fn of [library.handleLibrary, library.handleImport, library.handleVideoPatch, log.handleLog]) {
      expect(typeof fn).toBe("function");
    }
  });

  it("M3-3 (enrichment): the handler, the client and the numbers of a pass", () => {
    expect(typeof enrich.handleEnrich).toBe("function");
    expect(typeof youtube.createYouTubeClient).toBe("function");
    expect(youtube.YOUTUBE_IDS_PER_CALL).toBe(50);
    expect(youtube.YOUTUBE_CALLS_PER_PASS).toBe(10);
    expect(youtube.ENRICH_PASS_SIZE).toBe(youtube.YOUTUBE_IDS_PER_CALL * youtube.YOUTUBE_CALLS_PER_PASS);
    expect(youtube.YOUTUBE_PARTS.split(",")).toEqual(["snippet", "contentDetails", "statistics", "topicDetails"]);
    expect(youtube.YOUTUBE_FIELDS).toContain("snippet(");
    expect(youtube.YOUTUBE_FIELDS).not.toContain("thumbnails");
  });

  it("exports the types the next packages build on", () => {
    const types: [CredentialCheck, CredentialRefusal, GoogleConfig, IssuedSession, SessionRefusal, YouTubeFetch] = [
      { ok: false, reason: "expired" },
      "unknown-key",
      { keysUrl: "http://127.0.0.1:1/keys", clientId: "client.example.com" },
      { token: "a.b", expiresAt: "2026-12-05T12:00:00.000Z" },
      "bad-signature",
      { ok: false, failure: "quota", message: "Try again tomorrow." },
    ];
    expect(types).toHaveLength(6);
  });
});
