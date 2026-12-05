// The M3-0 contract of the Worker: every function the packages after it fill in exists with its final name, and every
// constant nothing calls yet has its settled value. Importing them here is also what keeps `knip` quiet about them
// until their packages use them (no file or folder is on knip's ignore list). Behaviour tests live beside each module.
import { API_ROUTES, CLASSIFY_RETRIES, type ClassifyResponse } from "shared";
import { describe, expect, it } from "vitest";
import * as auth from "./auth";
import type { CredentialCheck, CredentialRefusal, GoogleConfig } from "./auth";
import * as classify from "./classify";
import * as cors from "./cors";
import type { AccountContext } from "./deps";
import * as enrich from "./enrich";
import { DEFAULT_GEMINI_API_BASE, DEFAULT_GEMINI_MODEL } from "./env";
import * as labeller from "./labeller";
import * as labellerFake from "./labellerFake";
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

  it("M4-1a (labelling): the route, the stub and the labeller's names and numbers", async () => {
    expect(API_ROUTES.classify).toEqual({ method: "POST", path: "/classify" });
    expect(typeof classify.handleClassify).toBe("function");
    const ctx = { request: new Request("https://worker.example.com/classify", { method: "POST" }), email: "a@example.com", params: {} } as AccountContext;
    const response = await classify.handleClassify(ctx);
    expect(response.status).toBe(200);
    // The stub answers that nothing is left to do, in the final shape of `ClassifyResponse`.
    const stub: ClassifyResponse = { handled: 0, remaining: 0, videos: [], next: { action: "finished" } };
    expect(await response.json()).toEqual(stub);

    expect(labeller.VIDEOS_PER_LABEL_CALL).toBe(100);
    expect(labeller.DESCRIPTION_CHARS).toBe(500);
    expect(labeller.MAX_SUB_TOPICS).toBe(3);
    expect(labeller.BUSY_RETRY_SECONDS).toBe(30);
    expect(labeller.MINUTE_LIMIT_RETRY_SECONDS).toBe(60);
    expect([labeller.MIN_RETRY_SECONDS, labeller.MAX_RETRY_SECONDS, labeller.LABEL_TIMEOUT_SECONDS]).toEqual([1, 300, 90]);
    expect(labeller.categoryName("27")).toBe("Education");
    expect(CLASSIFY_RETRIES).toBe(3);
    expect(labeller.LABELLING_INSTRUCTION).toContain("You label YouTube videos");
    for (const fn of [labeller.toVideoLabels, labellerFake.scriptedLabeller, labeller.PLACEHOLDER_LABELLER.label]) {
      expect(typeof fn).toBe("function");
    }
    expect(DEFAULT_GEMINI_MODEL).toBe("gemini-3.5-flash-lite");
    expect(DEFAULT_GEMINI_API_BASE).toBe("https://generativelanguage.googleapis.com/v1beta");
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
