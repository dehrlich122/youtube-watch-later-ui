import { describe, expect, it, vi } from "vitest";
import { callApi } from "./apiClient";

const BASE = "https://worker.example.com";

function answer(status: number, body: unknown): typeof fetch {
  return vi.fn(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status })) as unknown as typeof fetch;
}

function sent(fake: typeof fetch): { url: string; init: RequestInit } {
  const [url, init] = (fake as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
  return { url, init };
}

describe("callApi", () => {
  it("sends the route's method, path, JSON body and a Bearer header for a route with a token", async () => {
    const fake = answer(200, { handled: 0, remaining: 0, videos: [] });
    const result = await callApi({ baseUrl: `${BASE}/`, route: "enrich", body: { a: 1 }, token: "tok-1", fetch: fake });
    const { url, init } = sent(fake);
    expect(url).toBe(`${BASE}/enrich`);
    expect(init.method).toBe("POST");
    expect(init.body).toBe('{"a":1}');
    expect(init.headers).toEqual({ "Content-Type": "application/json", Authorization: "Bearer tok-1" });
    expect(result).toEqual({ ok: true, value: { handled: 0, remaining: 0, videos: [] } });
  });

  it("sends no Authorization header for auth", async () => {
    const fake = answer(200, { sessionToken: "t", expiresAt: "x", email: "a@example.com" });
    await callApi({ baseUrl: BASE, route: "auth", body: { credential: "c" }, fetch: fake });
    const { init } = sent(fake);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
  });

  it("builds the video path from the id and sends no body for a bodyless route", async () => {
    const fake = answer(200, {});
    await callApi({ baseUrl: BASE, route: "video", videoId: "abc DEF", body: { watched: true }, token: "t", fetch: fake });
    expect(sent(fake).url).toBe(`${BASE}/video/abc%20DEF`);
    expect(sent(fake).init.method).toBe("PATCH");
    const plain = answer(200, { ok: true });
    await callApi({ baseUrl: BASE, route: "health", fetch: plain });
    expect(sent(plain).init.body).toBeUndefined();
    expect(sent(plain).init.method).toBe("GET");
  });

  it("answers an ApiError body as a value, with its status", async () => {
    const error = { code: "not-allowed", message: "This Google account has no access." };
    expect(await callApi({ baseUrl: BASE, route: "library", token: "t", fetch: answer(403, error) })).toEqual({
      ok: false,
      status: 403,
      error,
    });
  });

  it("answers a network failure in plain words, without throwing", async () => {
    const failing = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    const result = await callApi({ baseUrl: BASE, route: "library", token: "secret-token", fetch: failing });
    expect(result).toEqual({
      ok: false,
      status: 0,
      error: { code: "internal", message: "Could not reach the server. Check your connection and try again." },
    });
    expect(JSON.stringify(result)).not.toContain("secret-token");
  });

  it("answers an internal error for an answer that is not JSON or an error body that is not an ApiError", async () => {
    const notJson = await callApi({ baseUrl: BASE, route: "library", token: "t", fetch: answer(200, "<html>") });
    expect(notJson).toMatchObject({ ok: false, error: { code: "internal" } });
    const odd = await callApi({ baseUrl: BASE, route: "library", token: "t", fetch: answer(500, { code: "nope", message: "x" }) });
    expect(odd).toMatchObject({ ok: false, status: 500, error: { code: "internal" } });
  });
});
