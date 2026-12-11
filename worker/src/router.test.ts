// The router's fixed order of checks (router.ts's header) and its routing, with cors, the session and the allowlist
// replaced by simple stand-ins (their own tests belong to M3-1) and each route's handler replaced by a spy.
import { API_ROUTES, type ApiError, type ApiRoute, SESSION_HEADER, videoPath } from "shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountContext, Deps, RequestContext } from "./deps";
import type { Env } from "./env";
import { errorResponse } from "./errors";
import { scriptedLabeller } from "./labellerFake";
import { createMemoryStores, openMemoryStore } from "./storeMemory";
import { scriptedYouTube } from "./youtubeFake";

/** What the stand-ins were asked, in order, so a test can see which check ran before which. */
const calls = vi.hoisted(() => ({ order: [] as string[] }));

vi.mock("./cors", () => ({
  corsHeaders: (origin: string, allowed: string) => {
    calls.order.push("cors");
    if (!allowed.split(",").includes(origin)) return null;
    return { "Access-Control-Allow-Origin": origin, Vary: "Origin" };
  },
}));

vi.mock("./session", () => ({
  readSessionToken: async (header: string | null) => {
    calls.order.push("session");
    if (header === "Bearer good") return { ok: true, email: "alice@example.com" };
    if (header === "Bearer stranger") return { ok: true, email: "stranger@example.com" };
    if (header === "Bearer boom") throw new Error("secret detail of a crash");
    return { ok: false, reason: header === null ? "missing" : "bad-signature" };
  },
}));

vi.mock("./auth", () => ({
  isAllowedEmail: (email: string) => {
    calls.order.push("allowlist");
    return email === "alice@example.com";
  },
  handleAuth: async () => Response.json({ realAuthHandler: true }),
}));

// The imports below see the mocks above.
const { HANDLERS, handleRequest, matchRoute } = await import("./router");
const worker = (await import("./index")).default;

const SITE = "https://site.example.com";
const ENV = {
  ALLOWED_ORIGINS: `${SITE},http://localhost:5173`,
  ALLOWED_EMAILS: "alice@example.com",
  SESSION_SECRET: "test-only-not-a-secret",
  GOOGLE_CLIENT_ID: "client.example.com",
  GOOGLE_KEYS_URL: "http://127.0.0.1:1/keys",
  YOUTUBE_API_BASE: "http://127.0.0.1:1/youtube",
  YOUTUBE_API_KEY: "test-only-not-a-key",
} as Env;

const NOW = new Date("2026-12-05T12:00:00.000Z");

function deps(): Deps {
  const stores = createMemoryStores();
  return {
    env: ENV,
    now: () => NOW,
    openStore: (email) => openMemoryStore(stores, email),
    youtube: scriptedYouTube({}),
    labeller: scriptedLabeller({}),
    fetcher: () => Promise.reject(new Error("no network in tests")),
  };
}

/** One spy per route; each answers `{ route }` and remembers the context it was given. */
function spies() {
  const seen: Partial<Record<ApiRoute, RequestContext | AccountContext>> = {};
  const make = (route: ApiRoute) => async (ctx: RequestContext | AccountContext) => {
    calls.order.push(`handler:${route}`);
    seen[route] = ctx;
    return Response.json({ route });
  };
  const handlers = Object.fromEntries((Object.keys(API_ROUTES) as ApiRoute[]).map((r) => [r, make(r)])) as unknown as typeof HANDLERS;
  return { handlers, seen };
}

function request(method: string, path: string, init: { origin?: string; token?: string; body?: string } = {}): Request {
  const headers = new Headers();
  if (init.origin !== undefined) headers.set("Origin", init.origin);
  if (init.token !== undefined) headers.set(SESSION_HEADER, `Bearer ${init.token}`);
  return new Request(`https://worker.example.com${path}`, { method, headers, body: init.body });
}

async function errorOf(response: Response): Promise<ApiError> {
  return (await response.json()) as ApiError;
}

beforeEach(() => {
  calls.order.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("routing", () => {
  it("has a handler for every route", () => {
    expect(Object.keys(HANDLERS).sort()).toEqual(Object.keys(API_ROUTES).sort());
  });

  const CASES: Array<[ApiRoute, string, string, string | undefined]> = [
    ["health", "GET", "/health", undefined],
    ["auth", "POST", "/auth", '{"credential":"x"}'],
    ["library", "GET", "/library", undefined],
    ["import", "POST", "/import", '{"payload":{}}'],
    ["enrich", "POST", "/enrich", undefined],
    ["classify", "POST", "/classify", undefined],
    ["video", "PATCH", "/video/abc123", '{"watched":true}'],
    ["log", "GET", "/log", undefined],
  ];

  it.each(CASES)("sends %s (%s %s) to its handler", async (route, method, path, body) => {
    const { handlers, seen } = spies();
    const response = await handleRequest(request(method, path, { token: "good", body }), deps(), handlers);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ route });
    expect(Object.keys(seen)).toEqual([route]);
    expect(CASES.map(([r]) => r).sort()).toEqual(Object.keys(API_ROUTES).sort());
  });

  it("gives a handler the signed-in email, the path's parameters and the parsed body", async () => {
    const { handlers, seen } = spies();
    await handleRequest(request("PATCH", videoPath("a b/c"), { token: "good", body: '{"hidden":true}' }), deps(), handlers);
    const ctx = seen.video as AccountContext;
    expect(ctx.email).toBe("alice@example.com");
    expect(ctx.params).toEqual({ id: "a b/c" });
    expect(ctx.body).toEqual({ hidden: true });
    expect(ctx.request.method).toBe("PATCH");
  });

  it("gives the public routes no account, and a body only to the routes that take one", async () => {
    const { handlers, seen } = spies();
    await handleRequest(request("POST", "/auth", { body: '{"credential":"x"}' }), deps(), handlers);
    expect(seen.auth).not.toHaveProperty("email");
    expect(seen.auth?.body).toEqual({ credential: "x" });
    await handleRequest(request("POST", "/enrich", { token: "good", body: "not json, and not read" }), deps(), handlers);
    expect(seen.enrich?.body).toBeUndefined();
    await handleRequest(request("POST", "/classify", { token: "good", body: "not json, and not read" }), deps(), handlers);
    expect(seen.classify?.body).toBeUndefined();
    expect((seen.classify as AccountContext).email).toBe("alice@example.com");
  });

  it.each(["/enrich", "/classify"])("refuses POST %s without a valid session, before any handler runs", async (path) => {
    const { handlers } = spies();
    for (const token of [undefined, "forged"]) {
      const response = await handleRequest(request("POST", path, { token }), deps(), handlers);
      expect(response.status).toBe(401);
      expect((await errorOf(response)).code).toBe("unauthenticated");
    }
    const stranger = await handleRequest(request("POST", path, { token: "stranger" }), deps(), handlers);
    expect((await errorOf(stranger)).code).toBe("not-allowed");
    expect(calls.order.filter((step) => step.startsWith("handler"))).toEqual([]);
  });

  it("answers not-found for the wrong method on /classify", async () => {
    const { handlers } = spies();
    const response = await handleRequest(request("GET", "/classify", { token: "good" }), deps(), handlers);
    expect((await errorOf(response)).code).toBe("not-found");
  });

  it.each([
    ["an unknown path", "GET", "/nope"],
    ["the root", "GET", "/"],
    ["a trailing slash", "GET", "/health/"],
    ["a longer path", "GET", "/library/extra"],
    ["a video path with no id", "PATCH", "/video"],
    ["a video path with an empty id", "PATCH", "/video/"],
    ["a video path with a further segment", "PATCH", "/video/abc/def"],
    ["a video id with a broken escape", "PATCH", "/video/%E0%A4%A"],
    ["the wrong method on a known path", "POST", "/health"],
    ["the wrong method on /library", "POST", "/library"],
    ["the wrong method on /video/:id", "GET", "/video/abc"],
    ["DELETE on /import", "DELETE", "/import"],
  ])("answers not-found for %s", async (_what, method, path) => {
    const { handlers } = spies();
    const response = await handleRequest(request(method, path, { token: "good" }), deps(), handlers);
    expect(response.status).toBe(404);
    expect((await errorOf(response)).code).toBe("not-found");
    expect(calls.order.filter((step) => step.startsWith("handler"))).toEqual([]);
  });

  it("matches a route and decodes its parameter", () => {
    expect(matchRoute("GET", "/health")).toEqual({ route: "health", params: {} });
    expect(matchRoute("PATCH", "/video/a%2Fb")).toEqual({ route: "video", params: { id: "a/b" } });
    expect(matchRoute("GET", "/video/a")).toBeNull();
  });
});

describe("the order of checks", () => {
  it("refuses an origin that is not allowed before it looks at the session or the route, with no CORS headers", async () => {
    const { handlers } = spies();
    for (const path of ["/library", "/nope", "/health"]) {
      calls.order.length = 0;
      const response = await handleRequest(request("GET", path, { origin: "https://evil.example.com", token: "good" }), deps(), handlers);
      expect(response.status).toBe(403);
      expect((await errorOf(response)).code).toBe("not-allowed");
      expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
      expect(calls.order).toEqual(["cors"]);
    }
  });

  it("refuses the origin 'null' like any other that is not listed", async () => {
    const { handlers } = spies();
    const response = await handleRequest(request("GET", "/health", { origin: "null" }), deps(), handlers);
    expect(response.status).toBe(403);
  });

  it("answers a preflight from an allowed origin with 204 and CORS headers, with no session and no handler", async () => {
    const { handlers } = spies();
    for (const path of ["/library", "/video/abc", "/nope"]) {
      calls.order.length = 0;
      const response = await handleRequest(request("OPTIONS", path, { origin: SITE }), deps(), handlers);
      expect(response.status).toBe(204);
      expect(await response.text()).toBe("");
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
      expect(calls.order).toEqual(["cors"]);
    }
  });

  it("answers an OPTIONS with no origin as not-found, and one from a refused origin as not-allowed", async () => {
    const { handlers } = spies();
    expect((await errorOf(await handleRequest(request("OPTIONS", "/library"), deps(), handlers))).code).toBe("not-found");
    expect((await errorOf(await handleRequest(request("OPTIONS", "/library", { origin: "https://evil.example.com" }), deps(), handlers))).code).toBe("not-allowed");
  });

  it("checks the route before the session: an unknown path with no session is not-found", async () => {
    const { handlers } = spies();
    const response = await handleRequest(request("GET", "/nope"), deps(), handlers);
    expect((await errorOf(response)).code).toBe("not-found");
    expect(calls.order).toEqual([]);
  });

  it("checks the session before the body is parsed: no token with a body that is not JSON is unauthenticated", async () => {
    const { handlers } = spies();
    for (const [method, path] of [
      ["POST", "/import"],
      ["PATCH", "/video/abc"],
    ]) {
      calls.order.length = 0;
      const response = await handleRequest(request(method, path, { body: "{not json" }), deps(), handlers);
      expect(response.status).toBe(401);
      expect((await errorOf(response)).code).toBe("unauthenticated");
      expect(calls.order).toEqual(["session"]);
    }
  });

  it("answers a bad token as unauthenticated and never reveals why", async () => {
    const { handlers } = spies();
    const response = await handleRequest(request("GET", "/library", { token: "forged" }), deps(), handlers);
    expect(response.status).toBe(401);
    expect(JSON.stringify(await errorOf(response))).not.toContain("signature");
  });

  it("checks the allowlist again for a valid token: an email that has left it is not-allowed", async () => {
    const { handlers } = spies();
    const response = await handleRequest(request("GET", "/library", { token: "stranger" }), deps(), handlers);
    expect(response.status).toBe(403);
    expect((await errorOf(response)).code).toBe("not-allowed");
    expect(calls.order).toEqual(["session", "allowlist"]);
  });

  it("needs no session for health and auth", async () => {
    const { handlers } = spies();
    expect((await handleRequest(request("GET", "/health"), deps(), handlers)).status).toBe(200);
    expect((await handleRequest(request("POST", "/auth", { body: "{}" }), deps(), handlers)).status).toBe(200);
    expect(calls.order).toEqual(["handler:health", "handler:auth"]);
  });

  it("parses the body before the handler, and gives not-JSON as invalid-request with its reason", async () => {
    const { handlers } = spies();
    for (const [method, path, token] of [
      ["POST", "/auth", undefined],
      ["POST", "/import", "good"],
      ["PATCH", "/video/abc", "good"],
    ] as const) {
      calls.order.length = 0;
      const response = await handleRequest(request(method, path, { token, body: "{not json" }), deps(), handlers);
      expect(response.status).toBe(400);
      expect(await errorOf(response)).toMatchObject({ code: "invalid-request", reasons: ["body: not JSON"] });
      expect(calls.order.filter((step) => step.startsWith("handler"))).toEqual([]);
    }
    const empty = await handleRequest(request("POST", "/import", { token: "good" }), deps(), handlers);
    expect((await errorOf(empty)).code).toBe("invalid-request");
  });

  it("runs the checks in order for a request that passes them all", async () => {
    const { handlers } = spies();
    await handleRequest(request("POST", "/import", { origin: SITE, token: "good", body: "{}" }), deps(), handlers);
    expect(calls.order).toEqual(["cors", "session", "allowlist", "handler:import"]);
  });
});

describe("CORS headers on answers", () => {
  it("are on every answer to an allowed origin, errors included, and on none for a request with no origin", async () => {
    const { handlers } = spies();
    const answers = [
      await handleRequest(request("GET", "/health", { origin: SITE }), deps(), handlers),
      await handleRequest(request("GET", "/nope", { origin: SITE }), deps(), handlers),
      await handleRequest(request("GET", "/library", { origin: SITE }), deps(), handlers),
      await handleRequest(request("POST", "/import", { origin: SITE, token: "good", body: "x" }), deps(), handlers),
    ];
    expect(answers.map((r) => r.status)).toEqual([200, 404, 401, 400]);
    for (const response of answers) expect(response.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
    const plain = await handleRequest(request("GET", "/health"), deps(), handlers);
    expect(plain.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});

describe("a handler that fails", () => {
  it("answers internal with none of the thrown text, and logs it", async () => {
    const { handlers } = spies();
    handlers.library = async () => {
      throw new Error("KV exploded with key a:1234 and api-key-value");
    };
    const response = await handleRequest(request("GET", "/library", { token: "good" }), deps(), handlers);
    expect(response.status).toBe(500);
    const text = await response.text();
    expect(JSON.parse(text).code).toBe("internal");
    expect(text).not.toContain("KV exploded");
    expect(text).not.toContain("api-key-value");
    expect(console.error).toHaveBeenCalledWith("request failed:", "Error: KV exploded with key a:1234 and api-key-value");
  });

  it("answers internal for a handler that throws something that is not an error", async () => {
    const { handlers } = spies();
    handlers.library = async () => {
      throw "a plain string";
    };
    const response = await handleRequest(request("GET", "/library", { token: "good" }), deps(), handlers);
    expect((await errorOf(response)).code).toBe("internal");
  });

  it("answers internal when the session check itself throws, still with the CORS headers of an allowed origin", async () => {
    const { handlers } = spies();
    const response = await handleRequest(request("GET", "/library", { origin: SITE, token: "boom" }), deps(), handlers);
    expect(response.status).toBe(500);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
    expect(JSON.stringify(await errorOf(response))).not.toContain("secret detail");
  });
});

describe("the Worker's fetch", () => {
  const env = { ...ENV, STORE: {} } as unknown as Env;

  it("answers GET /health with { ok: true }", async () => {
    const response = await worker.fetch(request("GET", "/health"), env);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it("answers an unknown path with the not-found error body", async () => {
    const response = await worker.fetch(request("GET", "/nope"), env);
    expect(await response.json()).toEqual(await errorResponse("not-found").json());
  });
});
