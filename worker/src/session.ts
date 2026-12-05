// The Worker's own session token, issued by `POST /auth` and checked on every route but `health` and `auth`
// (M3-1 builds the bodies). Uses only `crypto.subtle`, `TextEncoder` and `btoa`/`atob`, which both the Workers
// runtime and Node have.
//
// Format: `<payload>.<signature>`, both base64url without padding (RFC 4648 section 5).
// - payload: the UTF-8 JSON `{"v":1,"email":"<email>","exp":<seconds>}`, where `email` is the address exactly as
//   Google's verified credential gave it and `exp` is the expiry as whole seconds since 1970 (UTC). Nothing else: no
//   name, no Google token, nothing secret. The payload is readable by anyone holding the token; it is signed, not
//   encrypted.
// - signature: HMAC-SHA-256 over the ASCII bytes of the payload's base64url text, keyed with the UTF-8 bytes of
//   `Env.SESSION_SECRET` (`crypto.subtle.importKey("raw", …, { name: "HMAC", hash: "SHA-256" }, false, [...])`).
//   Checked with `crypto.subtle.verify`, which compares in constant time; never by comparing strings.
// Changing `SESSION_SECRET` signs everyone out. A token is not revoked when the email leaves the allowlist; the
// router checks the allowlist again on every request instead (`router.ts`).
import { SESSION_SCHEME } from "shared";

/** How long a session token is accepted after it is issued (M3.md: 30 days). */
export const SESSION_DAYS = 30;

/** A new session: the token and when it stops being accepted (`AuthResponse.sessionToken` and `expiresAt`). */
export interface IssuedSession {
  token: string;
  /** `now` plus `SESSION_DAYS`, as `toISOString()` gives it, with the milliseconds that `exp` drops set to zero. */
  expiresAt: string;
}

/**
 * Why a session was refused. Every reason becomes `unauthenticated` (401); the reason is for logs and tests only and
 * never reaches the response.
 * - `missing`: no `Authorization` header, or one that is not `Bearer <token>` (scheme compared case-insensitively,
 *   one space, a non-empty token).
 * - `malformed`: not two base64url parts joined by one ".", or the payload is not the JSON above (`v` not 1, `email`
 *   not a non-empty string, `exp` not a whole number).
 * - `bad-signature`: the signature does not verify with `SESSION_SECRET`.
 * - `expired`: `exp` is not after `now` (compared in whole seconds: `exp * 1000 <= now.getTime()` is expired).
 */
export type SessionRefusal = "missing" | "malformed" | "bad-signature" | "expired";

export type SessionCheck = { ok: true; email: string } | { ok: false; reason: SessionRefusal };

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false });

/** Bytes as base64url text without padding (RFC 4648 section 5). */
export function base64urlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * The bytes of base64url text without padding, or null when it is not exactly that: another character, a length no
 * encoder produces, or trailing bits set (so one byte string has one spelling).
 */
export function base64urlDecode(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
  const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (text.length % 4)) % 4);
  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    return null;
  }
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return base64urlEncode(bytes) === text ? bytes : null;
}

/** The JSON a base64url part holds (UTF-8 text), or undefined when the part is none of those. */
export function decodeJsonPart(text: string): unknown {
  const bytes = base64urlDecode(text);
  if (bytes === null) return undefined;
  try {
    return JSON.parse(decoder.decode(bytes));
  } catch {
    return undefined;
  }
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  if (secret === "") throw new Error("SESSION_SECRET is empty");
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

/**
 * Issues a session token for `email` (already verified by Google and on the allowlist), valid until `now` plus
 * `SESSION_DAYS`. `secret` is `Env.SESSION_SECRET`; an empty secret throws (the Worker is misconfigured; the router
 * answers `internal`).
 */
export async function issueSessionToken(email: string, secret: string, now: Date): Promise<IssuedSession> {
  const key = await hmacKey(secret);
  const exp = Math.floor(now.getTime() / 1000) + SESSION_DAYS * 86_400;
  const payload = base64urlEncode(encoder.encode(JSON.stringify({ v: 1, email, exp })));
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return { token: `${payload}.${base64urlEncode(new Uint8Array(signature))}`, expiresAt: new Date(exp * 1000).toISOString() };
}

/**
 * Reads the session from a request's `Authorization` header value (`request.headers.get(SESSION_HEADER)`, so null
 * when absent) and gives the email it was issued for, or why it is refused. Checks, in order: the header's shape,
 * the token's shape, the signature (before trusting anything in the payload), then the expiry against `now`. An
 * empty `secret` throws, as in `issueSessionToken`.
 */
export async function readSessionToken(header: string | null, secret: string, now: Date): Promise<SessionCheck> {
  const key = await hmacKey(secret);
  const scheme = header === null ? null : /^(\S+) (\S+)$/.exec(header);
  if (scheme === null || scheme[1].toLowerCase() !== SESSION_SCHEME.toLowerCase()) return { ok: false, reason: "missing" };

  const parts = scheme[2].split(".");
  const signature = parts.length === 2 ? base64urlDecode(parts[1]) : null;
  if (signature === null || signature.length === 0 || parts[0] === "" || base64urlDecode(parts[0]) === null) {
    return { ok: false, reason: "malformed" };
  }
  if (!(await crypto.subtle.verify("HMAC", key, signature, encoder.encode(parts[0])))) return { ok: false, reason: "bad-signature" };

  const payload = decodeJsonPart(parts[0]);
  if (typeof payload !== "object" || payload === null) return { ok: false, reason: "malformed" };
  const { v, email, exp } = payload as Record<string, unknown>;
  if (v !== 1 || typeof email !== "string" || email === "" || typeof exp !== "number" || !Number.isInteger(exp)) {
    return { ok: false, reason: "malformed" };
  }
  if (exp * 1000 <= now.getTime()) return { ok: false, reason: "expired" };
  return { ok: true, email };
}
