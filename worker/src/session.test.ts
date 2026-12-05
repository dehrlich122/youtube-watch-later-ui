import { describe, expect, it } from "vitest";
import { base64urlDecode, base64urlEncode, issueSessionToken, readSessionToken, SESSION_DAYS } from "./session";

const SECRET = "test-only-not-a-secret";
const NOW = new Date("2026-12-05T12:00:00.789Z");
const EMAIL = "Alice@Example.com";
const encoder = new TextEncoder();

/** A token with this payload JSON, signed with `secret` the way the Worker signs. */
async function tokenOf(payload: unknown, secret = SECRET): Promise<string> {
  const text = base64urlEncode(encoder.encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(text));
  return `${text}.${base64urlEncode(new Uint8Array(signature))}`;
}

const read = (header: string | null, now = NOW, secret = SECRET) => readSessionToken(header, secret, now);

describe("issueSessionToken", () => {
  it("issues a token that reads back to the email, exactly as given", async () => {
    const { token } = await issueSessionToken(EMAIL, SECRET, NOW);
    expect(await read(`Bearer ${token}`)).toEqual({ ok: true, email: EMAIL });
  });

  it("expires 30 days on, with the milliseconds dropped", async () => {
    expect(SESSION_DAYS).toBe(30);
    const { expiresAt } = await issueSessionToken(EMAIL, SECRET, NOW);
    expect(expiresAt).toBe("2027-01-04T12:00:00.000Z");
  });

  it("has the documented format: <payload>.<signature>, base64url, payload JSON with v, email and exp only", async () => {
    const { token } = await issueSessionToken(EMAIL, SECRET, NOW);
    const parts = token.split(".");
    expect(parts).toHaveLength(2);
    for (const part of parts) expect(part).toMatch(/^[A-Za-z0-9_-]+$/);
    const payload = JSON.parse(new TextDecoder().decode(base64urlDecode(parts[0]) as Uint8Array));
    expect(payload).toEqual({ v: 1, email: EMAIL, exp: Math.floor(NOW.getTime() / 1000) + 30 * 86_400 });
    expect(Object.keys(payload)).toEqual(["v", "email", "exp"]);
  });

  it("throws on an empty secret", async () => {
    await expect(issueSessionToken(EMAIL, "", NOW)).rejects.toThrow();
  });
});

describe("readSessionToken", () => {
  it("throws on an empty secret, whatever the header", async () => {
    await expect(readSessionToken(null, "", NOW)).rejects.toThrow();
    await expect(readSessionToken("Bearer a.b", "", NOW)).rejects.toThrow();
  });

  it.each([
    ["no header", null],
    ["an empty header", ""],
    ["a header with only a scheme", "Bearer"],
    ["a header with a scheme and a space only", "Bearer "],
    ["another scheme", "Basic abc.def"],
    ["a token with no scheme", "abc.def"],
    ["two spaces", "Bearer  abc.def"],
    ["a space inside the token", "Bearer abc def"],
  ])("refuses %s as missing", async (_what, header) => {
    expect(await read(header)).toEqual({ ok: false, reason: "missing" });
  });

  it.each(["Bearer", "bearer", "BEARER", "bEaReR"])("accepts the scheme as %s", async (scheme) => {
    const { token } = await issueSessionToken(EMAIL, SECRET, NOW);
    expect(await read(`${scheme} ${token}`)).toEqual({ ok: true, email: EMAIL });
  });

  it.each([
    ["no dot", "Bearer abcdef"],
    ["three parts", "Bearer a.b.c"],
    ["an empty payload", "Bearer .abcd"],
    ["an empty signature", "Bearer abcd."],
    ["a character outside base64url", "Bearer ab+d.abcd"],
    ["padding", "Bearer abc=.abcd"],
    ["a length no encoder makes", "Bearer abcde.abcd"],
  ])("refuses %s as malformed", async (_what, header) => {
    expect(await read(header)).toEqual({ ok: false, reason: "malformed" });
  });

  it.each([
    ["not JSON", "not json"],
    ["a JSON string", JSON.stringify("text")],
    ["null", "null"],
  ])("refuses a signed payload that is %s as malformed", async (_what, text) => {
    const part = base64urlEncode(encoder.encode(text));
    const key = await crypto.subtle.importKey("raw", encoder.encode(SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const signature = base64urlEncode(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(part))));
    expect(await read(`Bearer ${part}.${signature}`)).toEqual({ ok: false, reason: "malformed" });
  });

  const exp = Math.floor(NOW.getTime() / 1000) + 60;
  it.each([
    ["v is not 1", { v: 2, email: EMAIL, exp }],
    ["v is missing", { email: EMAIL, exp }],
    ["email is empty", { v: 1, email: "", exp }],
    ["email is not a string", { v: 1, email: 7, exp }],
    ["exp is not a number", { v: 1, email: EMAIL, exp: "soon" }],
    ["exp is not whole", { v: 1, email: EMAIL, exp: exp + 0.5 }],
    ["exp is missing", { v: 1, email: EMAIL }],
  ])("refuses a signed payload where %s as malformed", async (_what, payload) => {
    expect(await read(`Bearer ${await tokenOf(payload)}`)).toEqual({ ok: false, reason: "malformed" });
  });

  it("refuses a token signed with another secret as bad-signature", async () => {
    const forged = await tokenOf({ v: 1, email: EMAIL, exp }, "another-test-secret");
    expect(await read(`Bearer ${forged}`)).toEqual({ ok: false, reason: "bad-signature" });
  });

  it("refuses a token read with another secret", async () => {
    const { token } = await issueSessionToken(EMAIL, SECRET, NOW);
    expect(await readSessionToken(`Bearer ${token}`, "another-test-secret", NOW)).toEqual({ ok: false, reason: "bad-signature" });
  });

  it("refuses a payload altered after signing, keeping the old signature", async () => {
    const { token } = await issueSessionToken("alice@example.com", SECRET, NOW);
    const [, signature] = token.split(".");
    const other = base64urlEncode(encoder.encode(JSON.stringify({ v: 1, email: "mallory@example.com", exp })));
    expect(await read(`Bearer ${other}.${signature}`)).toEqual({ ok: false, reason: "bad-signature" });
  });

  it("refuses a tampered exp as bad-signature, not as accepted", async () => {
    const { token } = await issueSessionToken(EMAIL, SECRET, NOW);
    const [payload, signature] = token.split(".");
    const parsed = JSON.parse(new TextDecoder().decode(base64urlDecode(payload) as Uint8Array));
    const longer = base64urlEncode(encoder.encode(JSON.stringify({ ...parsed, exp: parsed.exp + 10 * 86_400 })));
    expect(await read(`Bearer ${longer}.${signature}`)).toEqual({ ok: false, reason: "bad-signature" });
  });

  it("refuses a signature with a changed last character", async () => {
    const { token } = await issueSessionToken(EMAIL, SECRET, NOW);
    const swapped = token.endsWith("A") ? `${token.slice(0, -1)}B` : `${token.slice(0, -1)}A`;
    expect((await read(`Bearer ${swapped}`)).ok).toBe(false);
  });

  it.each([1, 31])("refuses a signature cut to its first %i byte(s)", async (length) => {
    const { token } = await issueSessionToken(EMAIL, SECRET, NOW);
    const [payload, signature] = token.split(".");
    const cut = base64urlEncode((base64urlDecode(signature) as Uint8Array).slice(0, length));
    expect((await read(`Bearer ${payload}.${cut}`)).ok).toBe(false);
  });

  it("refuses a token whose second has come: exp * 1000 <= now is expired, one second earlier is accepted", async () => {
    const { token } = await issueSessionToken(EMAIL, SECRET, NOW);
    const expMs = (Math.floor(NOW.getTime() / 1000) + 30 * 86_400) * 1000;
    expect(await read(`Bearer ${token}`, new Date(expMs - 1))).toEqual({ ok: true, email: EMAIL });
    expect(await read(`Bearer ${token}`, new Date(expMs))).toEqual({ ok: false, reason: "expired" });
    expect(await read(`Bearer ${token}`, new Date(expMs + 1))).toEqual({ ok: false, reason: "expired" });
  });

  it("checks the signature before the expiry: an altered, expired payload is bad-signature", async () => {
    const forged = await tokenOf({ v: 1, email: EMAIL, exp: 1 }, "another-test-secret");
    expect(await read(`Bearer ${forged}`)).toEqual({ ok: false, reason: "bad-signature" });
    expect(await read(`Bearer ${await tokenOf({ v: 1, email: EMAIL, exp: 1 })}`)).toEqual({ ok: false, reason: "expired" });
  });
});

describe("base64url", () => {
  it("round-trips bytes without padding", () => {
    for (const length of [0, 1, 2, 3, 4, 5, 32]) {
      const bytes = Uint8Array.from({ length }, (_, i) => (i * 53 + 250) % 256);
      const text = base64urlEncode(bytes);
      expect(text).not.toMatch(/[+/=]/);
      expect(base64urlDecode(text)).toEqual(bytes);
    }
  });

  it("refuses text that is not canonical", () => {
    expect(base64urlDecode("ab+d")).toBeNull();
    expect(base64urlDecode("abcde")).toBeNull();
    expect(base64urlDecode("QR")).toBeNull(); // trailing bits set: "QQ" is the one spelling of "A"
    expect(base64urlDecode("QQ")).toEqual(new Uint8Array([65]));
  });
});
