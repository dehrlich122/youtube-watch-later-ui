// Sign-in: the Google credential check against a key set served by a fake fetch, the allowlist, `POST /auth`, and the
// real router with the real cors, session and auth (nothing here is mocked). No request leaves the machine.
import { type ApiError, type AuthResponse, SESSION_HEADER } from "shared";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { clearGoogleKeyCache, handleAuth, isAllowedEmail, verifyGoogleCredential } from "./auth";
import type { Deps, RequestContext } from "./deps";
import type { Env } from "./env";
import { errorResponse } from "./errors";
import { handleRequest } from "./router";
import { base64urlEncode, readSessionToken } from "./session";
import { scriptedLabeller } from "./labellerFake";
import { createMemoryStores, openMemoryStore } from "./storeMemory";
import { goodClaims, keySetFetcher, makeTestKey, signCredential, TEST_CLIENT_ID, TEST_KEYS_URL, type TestKey } from "./testKeys";
import { scriptedYouTube } from "./youtubeFake";

const NOW = new Date("2026-12-05T12:00:00.000Z");
const NOW_SECONDS = NOW.getTime() / 1000;
const CONFIG = { keysUrl: TEST_KEYS_URL, clientId: TEST_CLIENT_ID };
const SITE = "https://site.example.com";
const encoder = new TextEncoder();

let keyA: TestKey;
let keyB: TestKey;
/** Signs with a key that is not in any served set but claims keyA's `kid`. */
let impostor: TestKey;

beforeAll(async () => {
  keyA = await makeTestKey("key-a");
  keyB = await makeTestKey("key-b");
  impostor = await makeTestKey("key-a");
});

beforeEach(() => {
  // The key cache is module memory: forget it, so one test's keys never answer the next one's.
  clearGoogleKeyCache();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const verify = (credential: string, fetcher: typeof fetch, now = NOW) => verifyGoogleCredential(credential, CONFIG, now, fetcher);
const refusedAs = (reason: string) => ({ ok: false, reason });

describe("verifyGoogleCredential: accepted", () => {
  it("accepts a token signed by the served key and gives the email exactly as the token has it", async () => {
    const { fetcher } = keySetFetcher([keyA, keyB]);
    const credential = await signCredential(keyB, goodClaims(NOW, { email: "Alice@Example.com" }));
    expect(await verify(credential, fetcher)).toEqual({ ok: true, email: "Alice@Example.com" });
  });

  it("accepts the other issuer spelling", async () => {
    const { fetcher } = keySetFetcher([keyA]);
    const credential = await signCredential(keyA, goodClaims(NOW, { iss: "accounts.google.com" }));
    expect((await verify(credential, fetcher)).ok).toBe(true);
  });

  it("accepts a token that expires one second after now", async () => {
    const { fetcher } = keySetFetcher([keyA]);
    const credential = await signCredential(keyA, goodClaims(NOW, { exp: NOW_SECONDS + 1 }));
    expect((await verify(credential, fetcher)).ok).toBe(true);
  });
});

describe("verifyGoogleCredential: refusals, one per check", () => {
  const served = () => keySetFetcher([keyA]);

  it("1. malformed: alg none (an unsigned token)", async () => {
    const { fetcher, state } = served();
    const claims = goodClaims(NOW);
    const none = `${base64urlEncode(encoder.encode('{"alg":"none","kid":"key-a"}'))}.${base64urlEncode(encoder.encode(JSON.stringify(claims)))}.`;
    expect(await verify(none, fetcher)).toEqual(refusedAs("malformed"));
    const withSignature = await signCredential(keyA, claims, { alg: "none" });
    expect(await verify(withSignature, fetcher)).toEqual(refusedAs("malformed"));
    expect(state.calls).toBe(0);
  });

  it("1. malformed: alg HS256, or any alg but RS256", async () => {
    const { fetcher } = served();
    for (const alg of ["HS256", "RS384", "rs256", "", 256]) {
      expect(await verify(await signCredential(keyA, goodClaims(NOW), { alg }), fetcher)).toEqual(refusedAs("malformed"));
    }
  });

  it("1. malformed: a kid that is missing or not a string", async () => {
    const { fetcher } = served();
    expect(await verify(await signCredential(keyA, goodClaims(NOW), { kid: undefined }), fetcher)).toEqual(refusedAs("malformed"));
    expect(await verify(await signCredential(keyA, goodClaims(NOW), { kid: 7 }), fetcher)).toEqual(refusedAs("malformed"));
  });

  it("1. malformed: garbage in place of the three parts", async () => {
    const { fetcher, state } = served();
    const good = await signCredential(keyA, goodClaims(NOW));
    const [header, payload, signature] = good.split(".");
    const json = (value: string) => base64urlEncode(encoder.encode(value));
    for (const garbage of [
      "",
      "garbage",
      "a.b",
      "a.b.c.d",
      "!!!.@@@.###",
      `${header}.${payload}`,
      `${header}.${payload}.`,
      `${header}.${payload}.${signature}.`,
      `${json("not json")}.${payload}.${signature}`,
      `${header}.${json("not json")}.${signature}`,
      `${json("[]")}.${payload}.${signature}`,
      `${header}.${json('"text"')}.${signature}`,
      `${header}.${json("null")}.${signature}`,
      `${header}.${payload}.${signature}=`,
      `${header}.${payload}.${signature}+`,
    ]) {
      expect(await verify(garbage, fetcher), garbage).toEqual(refusedAs("malformed"));
    }
    expect(state.calls).toBe(0);
  });

  it("2. unknown-key: a kid still missing after one more fetch (two fetches when a set was cached, one when not)", async () => {
    const { fetcher, state } = served();
    const stranger = await signCredential(keyB, goodClaims(NOW));
    expect(await verify(stranger, fetcher)).toEqual(refusedAs("unknown-key"));
    expect(state.calls).toBe(1);

    expect(await verify(stranger, fetcher)).toEqual(refusedAs("unknown-key"));
    expect(state.calls).toBe(2);
  });

  it("2. a rotated key: a kid missing from the cached set but in the refetched one is accepted", async () => {
    const { fetcher, state } = keySetFetcher([keyA]);
    expect((await verify(await signCredential(keyA, goodClaims(NOW)), fetcher)).ok).toBe(true);
    state.keys = [keyA, keyB];
    expect((await verify(await signCredential(keyB, goodClaims(NOW)), fetcher)).ok).toBe(true);
    expect(state.calls).toBe(2);
  });

  it("2. keys-unavailable: a fetch that fails, in each way", async () => {
    const credential = await signCredential(keyA, goodClaims(NOW));
    for (const fail of ["network", "status", "not-json", "not-a-key-set"] as const) {
      clearGoogleKeyCache();
      const { fetcher, state } = served();
      state.fail = fail;
      expect(await verify(credential, fetcher), fail).toEqual(refusedAs("keys-unavailable"));
    }
  });

  it("2. keys-unavailable: a body that is not an object, or an object with no keys list", async () => {
    const credential = await signCredential(keyA, goodClaims(NOW));
    for (const body of [null, [], "text", 7, {}, { keys: {} }]) {
      clearGoogleKeyCache();
      const fetcher = (async () => Response.json(body)) as typeof fetch;
      expect(await verify(credential, fetcher), JSON.stringify(body)).toEqual(refusedAs("keys-unavailable"));
    }
  });

  it("2. keys-unavailable: the refetch for an unknown kid fails", async () => {
    const { fetcher, state } = served();
    await verify(await signCredential(keyA, goodClaims(NOW)), fetcher);
    state.fail = "network";
    expect(await verify(await signCredential(keyB, goodClaims(NOW)), fetcher)).toEqual(refusedAs("keys-unavailable"));
  });

  it("2. a key list with an empty set is unknown-key, not unavailable", async () => {
    const { fetcher } = keySetFetcher([]);
    expect(await verify(await signCredential(keyA, goodClaims(NOW)), fetcher)).toEqual(refusedAs("unknown-key"));
  });

  it("3. bad-signature: signed by a different key that claims the served kid", async () => {
    const { fetcher } = served();
    expect(await verify(await signCredential(impostor, goodClaims(NOW)), fetcher)).toEqual(refusedAs("bad-signature"));
  });

  it("3. bad-signature: a payload altered after signing", async () => {
    const { fetcher } = served();
    const [header, , signature] = (await signCredential(keyA, goodClaims(NOW))).split(".");
    const altered = base64urlEncode(encoder.encode(JSON.stringify(goodClaims(NOW, { email: "mallory@example.com" }))));
    expect(await verify(`${header}.${altered}.${signature}`, fetcher)).toEqual(refusedAs("bad-signature"));
  });

  it("3. bad-signature: a key in the set that is not a usable RSA key", async () => {
    const credential = await signCredential(keyA, goodClaims(NOW));
    const fetcher = (async () => Response.json({ keys: [{ kid: "key-a", kty: "RSA", n: "AQAB", e: "!", alg: "RS256" }] })) as typeof fetch;
    expect(await verify(credential, fetcher)).toEqual(refusedAs("bad-signature"));
  });

  it("3. nothing in the payload is trusted first: a wrong audience under a bad signature is bad-signature", async () => {
    const { fetcher } = served();
    expect(await verify(await signCredential(impostor, goodClaims(NOW, { aud: "other.example.com" })), fetcher)).toEqual(refusedAs("bad-signature"));
  });

  it("4. wrong-audience", async () => {
    const { fetcher } = served();
    for (const aud of ["other.example.com", `${TEST_CLIENT_ID} `, TEST_CLIENT_ID.toUpperCase(), [TEST_CLIENT_ID], undefined, 7]) {
      expect(await verify(await signCredential(keyA, goodClaims(NOW, { aud })), fetcher)).toEqual(refusedAs("wrong-audience"));
    }
  });

  it("4. wrong-audience: never accepts an empty configured client id, even for an empty aud", async () => {
    const { fetcher } = served();
    const credential = await signCredential(keyA, goodClaims(NOW, { aud: "" }));
    expect(await verifyGoogleCredential(credential, { ...CONFIG, clientId: "" }, NOW, fetcher)).toEqual(refusedAs("wrong-audience"));
  });

  it("5. wrong-issuer", async () => {
    const { fetcher } = served();
    for (const iss of ["https://accounts.google.com.evil.example.com", "http://accounts.google.com", "accounts.google.com/", "evil.example.com", undefined]) {
      expect(await verify(await signCredential(keyA, goodClaims(NOW, { iss })), fetcher)).toEqual(refusedAs("wrong-issuer"));
    }
  });

  it("6. expired: one second ago, this very second, and a missing or non-number exp", async () => {
    const { fetcher } = served();
    for (const exp of [NOW_SECONDS - 1, NOW_SECONDS, 0, "9999999999", undefined, null]) {
      expect(await verify(await signCredential(keyA, goodClaims(NOW, { exp })), fetcher), String(exp)).toEqual(refusedAs("expired"));
    }
  });

  it("7. email-not-verified: false, the string 'true', anything else, a missing flag", async () => {
    const { fetcher } = served();
    for (const email_verified of [false, "true", 1, null, undefined]) {
      expect(await verify(await signCredential(keyA, goodClaims(NOW, { email_verified })), fetcher), String(email_verified)).toEqual(
        refusedAs("email-not-verified"),
      );
    }
  });

  it("7. email-not-verified: a missing, empty or non-string email", async () => {
    const { fetcher } = served();
    for (const email of [undefined, "", 7, null, ["alice@example.com"]]) {
      expect(await verify(await signCredential(keyA, goodClaims(NOW, { email })), fetcher)).toEqual(refusedAs("email-not-verified"));
    }
  });

  it("refuses with the first check that fails, in the documented order", async () => {
    const { fetcher } = served();
    const allWrong = { aud: "other.example.com", iss: "evil.example.com", exp: 1, email_verified: false };
    expect(await verify(await signCredential(keyA, goodClaims(NOW, allWrong)), fetcher)).toEqual(refusedAs("wrong-audience"));
    expect(await verify(await signCredential(keyA, goodClaims(NOW, { ...allWrong, aud: TEST_CLIENT_ID })), fetcher)).toEqual(refusedAs("wrong-issuer"));
    expect(await verify(await signCredential(keyA, goodClaims(NOW, { ...allWrong, aud: TEST_CLIENT_ID, iss: "accounts.google.com" })), fetcher)).toEqual(
      refusedAs("expired"),
    );
  });
});

describe("the key set cache", () => {
  it("is fetched once for two tokens", async () => {
    const { fetcher, state } = keySetFetcher([keyA, keyB]);
    expect((await verify(await signCredential(keyA, goodClaims(NOW)), fetcher)).ok).toBe(true);
    expect((await verify(await signCredential(keyB, goodClaims(NOW)), fetcher)).ok).toBe(true);
    expect(state.calls).toBe(1);
  });

  it("is used until max-age runs out, then fetched again", async () => {
    const { fetcher, state } = keySetFetcher([keyA], "public, max-age=300, must-revalidate");
    const credential = await signCredential(keyA, goodClaims(NOW));
    const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);
    await verify(credential, fetcher, at(0));
    await verify(credential, fetcher, at(299));
    expect(state.calls).toBe(1);
    await verify(credential, fetcher, at(300));
    expect(state.calls).toBe(2);
    await verify(credential, fetcher, at(599));
    expect(state.calls).toBe(2);
    await verify(credential, fetcher, at(600));
    expect(state.calls).toBe(3);
  });

  it("is kept one hour when the response has no max-age", async () => {
    for (const cacheControl of [undefined, "no-cache", "public"]) {
      clearGoogleKeyCache();
      const { fetcher, state } = keySetFetcher([keyA], cacheControl);
      const credential = await signCredential(keyA, goodClaims(NOW, { exp: NOW_SECONDS + 7200 }));
      await verify(credential, fetcher, NOW);
      await verify(credential, fetcher, new Date(NOW.getTime() + 3599_000));
      expect(state.calls, String(cacheControl)).toBe(1);
      await verify(credential, fetcher, new Date(NOW.getTime() + 3600_000));
      expect(state.calls, String(cacheControl)).toBe(2);
    }
  });

  it("does not remember a failure: the next sign-in tries again", async () => {
    const { fetcher, state } = keySetFetcher([keyA]);
    const credential = await signCredential(keyA, goodClaims(NOW));
    state.fail = "status";
    expect(await verify(credential, fetcher)).toEqual(refusedAs("keys-unavailable"));
    state.fail = undefined;
    expect((await verify(credential, fetcher)).ok).toBe(true);
    expect(state.calls).toBe(2);
  });

  it("is forgotten by clearGoogleKeyCache, and keyed by the address it came from", async () => {
    const { fetcher, state } = keySetFetcher([keyA]);
    const credential = await signCredential(keyA, goodClaims(NOW));
    await verify(credential, fetcher);
    clearGoogleKeyCache();
    await verify(credential, fetcher);
    expect(state.calls).toBe(2);
    // A different address must not be answered from the first address's keys: it is fetched (the stand-in refuses it).
    const elsewhere = { ...CONFIG, keysUrl: "https://elsewhere.example.com/certs" };
    expect(await verifyGoogleCredential(credential, elsewhere, NOW, fetcher)).toEqual(refusedAs("keys-unavailable"));
    expect(state.calls).toBe(3);
  });
});

describe("isAllowedEmail", () => {
  it("ignores case on both sides and spaces around entries, and skips empty entries", () => {
    const list = " Alice@Example.com , ,bob@example.com,, ";
    expect(isAllowedEmail("alice@example.com", list)).toBe(true);
    expect(isAllowedEmail("ALICE@EXAMPLE.COM", list)).toBe(true);
    expect(isAllowedEmail("Bob@example.com", list)).toBe(true);
  });

  it("allows nobody not listed: no wildcard, no domain, no substring", () => {
    const list = "alice@example.com,*@example.org,example.net,@example.com";
    for (const email of ["carol@example.com", "x@example.org", "carol@example.net", "xalice@example.com", "alice@example.com.evil.example.com", "carol@@example.com"]) {
      expect(isAllowedEmail(email, list), email).toBe(false);
    }
  });

  it("refuses an email with a non-ASCII character even when it lower-cases to a listed one", () => {
    expect("Kate@example.com".toLowerCase()).toBe("kate@example.com");
    expect(isAllowedEmail("kate@example.com", "kate@example.com")).toBe(true);
    expect(isAllowedEmail("Kate@example.com", "kate@example.com")).toBe(false);
    expect(isAllowedEmail("İda@example.com", "i̇da@example.com,ida@example.com")).toBe(false);
    expect(isAllowedEmail("kate@example.com", "Kate@example.com")).toBe(false);
  });

  it("allows nobody when the list is empty, including an empty email", () => {
    expect(isAllowedEmail("alice@example.com", "")).toBe(false);
    expect(isAllowedEmail("alice@example.com", " , ,")).toBe(false);
    expect(isAllowedEmail("", "")).toBe(false);
    expect(isAllowedEmail("", ",alice@example.com")).toBe(false);
  });
});

const ENV = {
  ALLOWED_ORIGINS: `${SITE},http://localhost:5173`,
  ALLOWED_EMAILS: " Alice@Example.com ,bob@example.com",
  SESSION_SECRET: "test-only-not-a-secret",
  GOOGLE_CLIENT_ID: TEST_CLIENT_ID,
  GOOGLE_KEYS_URL: TEST_KEYS_URL,
  YOUTUBE_API_BASE: "http://127.0.0.1:1/youtube",
  YOUTUBE_API_KEY: "test-only-not-a-key",
} as Env;

function makeDeps(fetcher: typeof fetch, env: Partial<Env> = {}): Deps {
  const stores = createMemoryStores();
  return {
    env: { ...ENV, ...env },
    now: () => NOW,
    openStore: (email) => openMemoryStore(stores, email),
    youtube: scriptedYouTube({}),
    labeller: scriptedLabeller({}),
    fetcher,
  };
}

function authContext(deps: Deps, body: unknown): RequestContext {
  return { request: new Request("https://worker.example.com/auth", { method: "POST" }), deps, body };
}

async function errorOf(response: Response): Promise<ApiError> {
  return (await response.json()) as ApiError;
}

describe("handleAuth", () => {
  it("answers exactly AuthResponse for an allowed email, and the token reads back to that email", async () => {
    const { fetcher } = keySetFetcher([keyA]);
    const deps = makeDeps(fetcher);
    const credential = await signCredential(keyA, goodClaims(NOW, { email: "ALICE@example.com" }));
    const response = await handleAuth(authContext(deps, { credential }));
    expect(response.status).toBe(200);
    const body = (await response.json()) as AuthResponse;
    expect(Object.keys(body).sort()).toEqual(["email", "expiresAt", "sessionToken"]);
    expect(body.email).toBe("ALICE@example.com");
    expect(body.expiresAt).toBe("2027-01-04T12:00:00.000Z");
    expect(await readSessionToken(`Bearer ${body.sessionToken}`, ENV.SESSION_SECRET, NOW)).toEqual({ ok: true, email: "ALICE@example.com" });
    expect(JSON.stringify(body)).not.toContain(credential);
  });

  it.each([
    ["not an object", "text"],
    ["null", null],
    ["an array", ["x"]],
    ["no credential", {}],
    ["an empty credential", { credential: "" }],
    ["a credential that is not a string", { credential: 7 }],
    ["a credential that is an object", { credential: { token: "x" } }],
  ])("refuses a body that is %s as invalid-request with reasons, and never asks Google", async (_what, body) => {
    const { fetcher, state } = keySetFetcher([keyA]);
    const response = await handleAuth(authContext(makeDeps(fetcher), body));
    expect(response.status).toBe(400);
    const error = await errorOf(response);
    expect(error.code).toBe("invalid-request");
    expect(error.reasons?.length).toBeGreaterThan(0);
    expect(state.calls).toBe(0);
  });

  it("answers unauthenticated, with only the plain default words, for each refused credential", async () => {
    const { fetcher } = keySetFetcher([keyA]);
    const plain = await (await errorResponse("unauthenticated")).json();
    const credentials = [
      "garbage",
      await signCredential(keyB, goodClaims(NOW)),
      await signCredential(impostor, goodClaims(NOW)),
      await signCredential(keyA, goodClaims(NOW, { aud: "other.example.com" })),
      await signCredential(keyA, goodClaims(NOW, { iss: "evil.example.com" })),
      await signCredential(keyA, goodClaims(NOW, { exp: NOW_SECONDS - 1 })),
      await signCredential(keyA, goodClaims(NOW, { email_verified: false })),
    ];
    for (const credential of credentials) {
      const response = await handleAuth(authContext(makeDeps(fetcher), { credential }));
      expect(response.status, credential).toBe(401);
      const text = await response.text();
      expect(JSON.parse(text)).toEqual(plain);
      expect(text).not.toContain(credential);
    }
  });

  it("answers internal when Google's keys are unavailable: the fault is not the user's", async () => {
    const { fetcher, state } = keySetFetcher([keyA]);
    state.fail = "network";
    const credential = await signCredential(keyA, goodClaims(NOW));
    const response = await handleAuth(authContext(makeDeps(fetcher), { credential }));
    expect(response.status).toBe(500);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual(await errorResponse("internal").json());
    expect(text).not.toContain("network down");
  });

  it("answers not-allowed for a verified email that is off the list, with no token", async () => {
    const { fetcher } = keySetFetcher([keyA]);
    const credential = await signCredential(keyA, goodClaims(NOW, { email: "carol@example.com" }));
    const response = await handleAuth(authContext(makeDeps(fetcher), { credential }));
    expect(response.status).toBe(403);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual(await errorResponse("not-allowed").json());
    expect(text).not.toContain("carol");
  });

  it("answers not-allowed for a verified Kelvin-sign look-alike of a listed email", async () => {
    const { fetcher } = keySetFetcher([keyA]);
    const credential = await signCredential(keyA, goodClaims(NOW, { email: "Kate@example.com" }));
    const response = await handleAuth(authContext(makeDeps(fetcher, { ALLOWED_EMAILS: "kate@example.com" }), { credential }));
    expect(response.status).toBe(403);
    expect((await errorOf(response)).code).toBe("not-allowed");
  });

  it("allows nobody when the allowlist is empty", async () => {
    const { fetcher } = keySetFetcher([keyA]);
    const credential = await signCredential(keyA, goodClaims(NOW));
    const response = await handleAuth(authContext(makeDeps(fetcher, { ALLOWED_EMAILS: "" }), { credential }));
    expect((await errorOf(response)).code).toBe("not-allowed");
  });

  it("matches the allowlist ignoring case and spaces", async () => {
    const { fetcher } = keySetFetcher([keyA]);
    const credential = await signCredential(keyA, goodClaims(NOW, { email: "bob@example.com" }));
    const response = await handleAuth(authContext(makeDeps(fetcher, { ALLOWED_EMAILS: "  BOB@EXAMPLE.COM  ,x@example.com" }), { credential }));
    expect(response.status).toBe(200);
  });

  it("logs the refusal reason but never the credential", async () => {
    const { fetcher } = keySetFetcher([keyA]);
    const credential = await signCredential(keyA, goodClaims(NOW, { aud: "other.example.com" }));
    await handleAuth(authContext(makeDeps(fetcher), { credential }));
    expect(console.warn).toHaveBeenCalledWith("sign-in refused:", "wrong-audience");
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(credential);
  });
});

describe("the real router with the real cors, session and auth", () => {
  function call(deps: Deps, method: string, path: string, init: { origin?: string; token?: string; body?: unknown } = {}): Promise<Response> {
    const headers = new Headers();
    if (init.origin !== undefined) headers.set("Origin", init.origin);
    if (init.token !== undefined) headers.set(SESSION_HEADER, `Bearer ${init.token}`);
    const body = init.body === undefined ? undefined : JSON.stringify(init.body);
    return handleRequest(new Request(`https://worker.example.com${path}`, { method, headers, body }), deps);
  }

  const idle = () => makeDeps((async () => Promise.reject(new Error("no network in tests"))) as typeof fetch);

  it("refuses a disallowed Origin with 403 and no CORS headers", async () => {
    for (const origin of ["https://evil.example.com", "null", "*", `${SITE}/`, "http://site.example.com"]) {
      const response = await call(idle(), "GET", "/health", { origin });
      expect(response.status, origin).toBe(403);
      expect((await errorOf(response)).code).toBe("not-allowed");
      expect([...response.headers.keys()].filter((name) => name.toLowerCase().startsWith("access-control"))).toEqual([]);
    }
  });

  it("answers an allowed Origin's preflight with 204, the headers and no body", async () => {
    const response = await call(idle(), "OPTIONS", "/import", { origin: SITE });
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
    expect(response.headers.get("Access-Control-Allow-Methods")).toBe("GET, POST, PATCH, OPTIONS");
    expect(response.headers.get("Access-Control-Allow-Headers")).toBe("Authorization, Content-Type");
    expect(response.headers.get("Access-Control-Max-Age")).toBe("86400");
    expect(response.headers.get("Vary")).toBe("Origin");
  });

  it("answers a tokened route without a session with 401, CORS headers included for an allowed Origin", async () => {
    for (const [method, path] of [
      ["GET", "/library"],
      ["POST", "/import"],
      ["POST", "/enrich"],
      ["PATCH", "/video/abc"],
      ["GET", "/log"],
    ]) {
      const bare = await call(idle(), method, path);
      expect(bare.status, path).toBe(401);
      expect((await errorOf(bare)).code).toBe("unauthenticated");
      expect(bare.headers.get("Access-Control-Allow-Origin")).toBeNull();
      const cross = await call(idle(), method, path, { origin: SITE });
      expect(cross.status, path).toBe(401);
      expect(cross.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
    }
  });

  it("answers 401 for a forged, expired or garbled token, and never says which", async () => {
    const deps = idle();
    const foreign = (await import("./session")).issueSessionToken;
    const forged = (await foreign("alice@example.com", "another-test-secret", NOW)).token;
    const expired = (await foreign("alice@example.com", ENV.SESSION_SECRET, new Date(NOW.getTime() - 31 * 86_400_000))).token;
    for (const token of [forged, expired, "garbage", "a.b"]) {
      const response = await call(deps, "GET", "/library", { token });
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual(await errorResponse("unauthenticated").json());
    }
  });

  it("signs in through POST /auth with CORS headers, and the token passes the session check", async () => {
    const { fetcher } = keySetFetcher([keyA]);
    const deps = makeDeps(fetcher);
    const credential = await signCredential(keyA, goodClaims(NOW));
    const signIn = await call(deps, "POST", "/auth", { origin: SITE, body: { credential } });
    expect(signIn.status).toBe(200);
    expect(signIn.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
    const { sessionToken, email } = (await signIn.json()) as AuthResponse;
    expect(email).toBe("alice@example.com");

    const next = await call(deps, "GET", "/library", { token: sessionToken });
    expect(next.status).not.toBe(401);
    expect(next.status).not.toBe(403);
  });

  it("asks the allowlist again on every request: a valid token of an email that has left the list is 403", async () => {
    const { fetcher } = keySetFetcher([keyA]);
    const credential = await signCredential(keyA, goodClaims(NOW));
    const signIn = await call(makeDeps(fetcher), "POST", "/auth", { body: { credential } });
    const { sessionToken } = (await signIn.json()) as AuthResponse;
    const afterRemoval = makeDeps(fetcher, { ALLOWED_EMAILS: "bob@example.com" });
    const response = await call(afterRemoval, "GET", "/library", { token: sessionToken });
    expect(response.status).toBe(403);
    expect((await errorOf(response)).code).toBe("not-allowed");
  });

  it("answers POST /auth with a body that is not JSON as invalid-request, and with no credential as unauthenticated without asking Google first", async () => {
    const { fetcher, state } = keySetFetcher([keyA]);
    const deps = makeDeps(fetcher);
    const notJson = await handleRequest(new Request("https://worker.example.com/auth", { method: "POST", body: "{nope" }), deps);
    expect(notJson.status).toBe(400);
    const wrong = await call(deps, "POST", "/auth", { body: { credential: "garbage" } });
    expect(wrong.status).toBe(401);
    expect(state.calls).toBe(0);
  });

  it("answers internal, with no detail, when the session secret is not set", async () => {
    const { fetcher } = keySetFetcher([keyA]);
    const credential = await signCredential(keyA, goodClaims(NOW));
    const response = await call(makeDeps(fetcher, { SESSION_SECRET: "" }), "POST", "/auth", { body: { credential } });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(await errorResponse("internal").json());
    const tokened = await call(makeDeps(fetcher, { SESSION_SECRET: "" }), "GET", "/library", { token: "a.b" });
    expect(tokened.status).toBe(500);
  });
});
