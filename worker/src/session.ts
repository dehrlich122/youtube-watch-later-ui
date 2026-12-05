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
import { NotBuiltError } from "./errors";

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

/**
 * Issues a session token for `email` (already verified by Google and on the allowlist), valid until `now` plus
 * `SESSION_DAYS`. `secret` is `Env.SESSION_SECRET`; an empty secret throws (the Worker is misconfigured; the router
 * answers `internal`).
 */
export async function issueSessionToken(email: string, secret: string, now: Date): Promise<IssuedSession> {
  void email;
  void secret;
  void now;
  throw new NotBuiltError("M3-1");
}

/**
 * Reads the session from a request's `Authorization` header value (`request.headers.get(SESSION_HEADER)`, so null
 * when absent) and gives the email it was issued for, or why it is refused. Checks, in order: the header's shape,
 * the token's shape, the signature (before trusting anything in the payload), then the expiry against `now`. An
 * empty `secret` throws, as in `issueSessionToken`.
 */
export async function readSessionToken(header: string | null, secret: string, now: Date): Promise<SessionCheck> {
  void header;
  void secret;
  void now;
  throw new NotBuiltError("M3-1");
}
