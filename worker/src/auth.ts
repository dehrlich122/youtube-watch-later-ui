// Sign-in: checking Google's credential, the allowlist, and `POST /auth` (M3-1 builds the bodies).
//
// The credential is a Google ID token, a JWT signed RS256 (RFC 7519; Google Identity Services, "Verify the Google ID
// token on your server side"). `verifyGoogleCredential` accepts it only when every one of these holds, checked in
// this order, and refuses with the first that fails:
// 1. Shape: three base64url parts; the header is JSON with `alg` "RS256" and a string `kid`; the payload is JSON.
//    Otherwise `malformed`. Any other `alg` (including "none") is `malformed`.
// 2. Key: the `kid` is in Google's key set (a JWK set: `{ keys: [{ kid, kty: "RSA", n, e, alg, use }] }`) fetched with
//    `fetcher(keysUrl)`, where `keysUrl` is `Env.GOOGLE_KEYS_URL` (Google's is
//    "https://www.googleapis.com/oauth2/v3/certs"). The set is cached in module memory (one isolate) until the
//    response's `Cache-Control: max-age` runs out, or for one hour when it has none. A `kid` not in a cached set
//    fetches the set once more before refusing (Google rotates its keys). A fetch that fails, or a body that is not a
//    key set, is `keys-unavailable`; a `kid` still not found is `unknown-key`.
// 3. Signature: `crypto.subtle.importKey("jwk", key, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, …)` then
//    `crypto.subtle.verify` over the ASCII bytes of `<header>.<payload>`. Otherwise `bad-signature`. Nothing in the
//    payload is trusted before this passes.
// 4. `aud` equals `clientId` (`Env.GOOGLE_CLIENT_ID`) exactly. Otherwise `wrong-audience`.
// 5. `iss` is "accounts.google.com" or "https://accounts.google.com". Otherwise `wrong-issuer`.
// 6. `exp` (whole seconds) is after `now`: `exp * 1000 > now.getTime()`, no leeway. Otherwise `expired`.
// 7. `email` is a non-empty string and `email_verified` is the boolean true. Otherwise `email-not-verified`.
// Then the result is `{ ok: true, email }`, the email exactly as the token gives it.
//
// `POST /auth` (`handleAuth`): the body (already parsed as JSON by the router) must be an object with a non-empty
// string `credential`, else `invalid-request` with reasons. Then `verifyGoogleCredential`: `keys-unavailable` is
// `internal` (the fault is not the user's), every other refusal is `unauthenticated`. Then `isAllowedEmail`, else
// `not-allowed`. Then `issueSessionToken`, answered as `AuthResponse` (`sessionToken`, `expiresAt`, `email`).
// Nothing about the credential or the refusal reason is put in the response.
import type { RequestContext } from "./deps";
import { NotBuiltError, notBuilt } from "./errors";

/** Why a Google credential was refused; see the numbered checks above. */
export type CredentialRefusal =
  | "malformed"
  | "keys-unavailable"
  | "unknown-key"
  | "bad-signature"
  | "wrong-audience"
  | "wrong-issuer"
  | "expired"
  | "email-not-verified";

export type CredentialCheck = { ok: true; email: string } | { ok: false; reason: CredentialRefusal };

/** Where Google's keys are and whose app the credential must be for: `Env.GOOGLE_KEYS_URL` and `GOOGLE_CLIENT_ID`. */
export interface GoogleConfig {
  keysUrl: string;
  clientId: string;
}

/**
 * Verifies a Google ID token as described at the top of this file. `fetcher` is the global `fetch` in the Worker; a
 * test passes one that serves its own key set, so no request leaves the machine.
 */
export async function verifyGoogleCredential(
  credential: string,
  config: GoogleConfig,
  now: Date,
  fetcher: typeof fetch,
): Promise<CredentialCheck> {
  void credential;
  void config;
  void now;
  void fetcher;
  throw new NotBuiltError("M3-1");
}

/**
 * Whether `email` may use the Worker. `allowedEmails` is `Env.ALLOWED_EMAILS`: comma-separated, each entry trimmed,
 * empty entries ignored. Compared case-insensitively (both sides lower-cased); no wildcards, no domain matching. An
 * empty list allows nobody.
 */
export function isAllowedEmail(email: string, allowedEmails: string): boolean {
  void email;
  void allowedEmails;
  throw new NotBuiltError("M3-1");
}

/** `POST /auth`: see the top of this file. */
export async function handleAuth(ctx: RequestContext): Promise<Response> {
  void ctx;
  return notBuilt("M3-1");
}
