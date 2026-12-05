import { describe, expect, it } from "vitest";
import { corsHeaders, PREFLIGHT_MAX_AGE_SECONDS } from "./cors";

const SITE = "https://site.example.com";
const LOCAL = "http://localhost:5173";

describe("corsHeaders", () => {
  it("gives exactly the five headers for an allowed origin", () => {
    expect(corsHeaders(SITE, `${SITE},${LOCAL}`)).toEqual({
      "Access-Control-Allow-Origin": SITE,
      "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Max-Age": "86400",
      Vary: "Origin",
    });
    expect(PREFLIGHT_MAX_AGE_SECONDS).toBe(86_400);
  });

  it("echoes the origin itself, never a wildcard, and sends no credentials header", () => {
    const headers = corsHeaders(LOCAL, `${SITE},${LOCAL}`);
    expect(headers?.["Access-Control-Allow-Origin"]).toBe(LOCAL);
    expect(headers).not.toHaveProperty("Access-Control-Allow-Credentials");
  });

  it("refuses an origin that is not listed", () => {
    expect(corsHeaders("https://evil.example.com", `${SITE},${LOCAL}`)).toBeNull();
  });

  it("matches exactly: scheme, host, port and case all count, and a path or trailing slash is not the origin", () => {
    for (const other of ["http://site.example.com", "https://site.example.com:8443", "https://SITE.example.com", `${SITE}/`, "https://site.example.com.evil.example.com", "https://example.com"]) {
      expect(corsHeaders(other, SITE)).toBeNull();
    }
  });

  it('never allows "null" or "*", whatever the list says', () => {
    expect(corsHeaders("null", `null,${SITE}`)).toBeNull();
    expect(corsHeaders("*", `*,${SITE}`)).toBeNull();
    expect(corsHeaders("null", "")).toBeNull();
  });

  it("trims each entry and ignores empty ones", () => {
    const list = ` ${SITE} , ,, ${LOCAL},`;
    expect(corsHeaders(SITE, list)).not.toBeNull();
    expect(corsHeaders(LOCAL, list)).not.toBeNull();
    expect(corsHeaders("", list)).toBeNull();
  });

  it("allows nobody when the list is empty", () => {
    expect(corsHeaders(SITE, "")).toBeNull();
    expect(corsHeaders(SITE, " , ")).toBeNull();
  });
});
