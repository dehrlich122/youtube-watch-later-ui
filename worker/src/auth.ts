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
import type { AuthResponse } from "shared";
import type { RequestContext } from "./deps";
import { errorResponse, jsonResponse } from "./errors";
import { base64urlDecode, decodeJsonPart, issueSessionToken } from "./session";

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

/** One key of Google's set: the JWK, with the `kid` a token names. */
type GoogleKey = JsonWebKey & { kid: string };

/** Google's key set as last fetched, for the `keysUrl` it came from, and the moment it stops being used. */
interface KeyCache {
  keysUrl: string;
  keys: GoogleKey[];
  expiresAt: number;
}

/** The key set when it carries no `Cache-Control: max-age`: one hour. */
const DEFAULT_KEYS_MAX_AGE_SECONDS = 3600;

/** Module memory, so one isolate fetches Google's keys once per `max-age`, not once per sign-in. */
let keyCache: KeyCache | null = null;

/** Forgets the cached key set. Tests call it before each test so one test's keys never answer the next one's. */
export function clearGoogleKeyCache(): void {
  keyCache = null;
}

/** Fetches Google's key set and caches it, or null when the fetch fails or the body is not a key set. */
async function fetchKeySet(keysUrl: string, now: Date, fetcher: typeof fetch): Promise<GoogleKey[] | null> {
  try {
    const response = await fetcher(keysUrl);
    if (!response.ok) return null;
    const body: unknown = await response.json();
    const list = typeof body === "object" && body !== null ? (body as { keys?: unknown }).keys : undefined;
    if (!Array.isArray(list)) return null;
    const keys = list.filter((key): key is GoogleKey => typeof key === "object" && key !== null && typeof key.kid === "string");
    const maxAge = /max-age=(\d+)/i.exec(response.headers.get("Cache-Control") ?? "");
    const seconds = maxAge === null ? DEFAULT_KEYS_MAX_AGE_SECONDS : Number(maxAge[1]);
    keyCache = { keysUrl, keys, expiresAt: now.getTime() + seconds * 1000 };
    return keys;
  } catch {
    return null;
  }
}

/** The key a token names: from the cached set, or after one more fetch when the cached set does not hold it. */
async function findKey(kid: string, keysUrl: string, now: Date, fetcher: typeof fetch): Promise<GoogleKey | CredentialRefusal> {
  const cached = keyCache !== null && keyCache.keysUrl === keysUrl && now.getTime() < keyCache.expiresAt ? keyCache.keys : null;
  const keys = cached ?? (await fetchKeySet(keysUrl, now, fetcher));
  if (keys === null) return "keys-unavailable";
  const found = keys.find((key) => key.kid === kid);
  if (found !== undefined) return found;
  if (cached === null) return "unknown-key";
  const fresh = await fetchKeySet(keysUrl, now, fetcher);
  if (fresh === null) return "keys-unavailable";
  return fresh.find((key) => key.kid === kid) ?? "unknown-key";
}

async function signatureHolds(key: GoogleKey, signed: string, signature: Uint8Array): Promise<boolean> {
  try {
    const imported = await crypto.subtle.importKey("jwk", key, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    return await crypto.subtle.verify("RSASSA-PKCS1-v1_5", imported, signature, new TextEncoder().encode(signed));
  } catch {
    return false;
  }
}

const refused = (reason: CredentialRefusal): CredentialCheck => ({ ok: false, reason });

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
  const parts = credential.split(".");
  if (parts.length !== 3) return refused("malformed");
  const header = decodeJsonPart(parts[0]);
  const claims = decodeJsonPart(parts[1]);
  const signature = base64urlDecode(parts[2]);
  if (typeof header !== "object" || header === null || typeof claims !== "object" || claims === null || signature === null) {
    return refused("malformed");
  }
  const { alg, kid } = header as Record<string, unknown>;
  if (alg !== "RS256" || typeof kid !== "string" || signature.length === 0) return refused("malformed");

  const key = await findKey(kid, config.keysUrl, now, fetcher);
  if (typeof key === "string") return refused(key);
  if (!(await signatureHolds(key, `${parts[0]}.${parts[1]}`, signature))) return refused("bad-signature");

  const { aud, iss, exp, email, email_verified: verified } = claims as Record<string, unknown>;
  if (config.clientId === "" || aud !== config.clientId) return refused("wrong-audience");
  if (iss !== "accounts.google.com" && iss !== "https://accounts.google.com") return refused("wrong-issuer");
  if (typeof exp !== "number" || !(exp * 1000 > now.getTime())) return refused("expired");
  if (typeof email !== "string" || email === "" || verified !== true) return refused("email-not-verified");
  return { ok: true, email };
}

/**
 * Whether `email` may use the Worker. `allowedEmails` is `Env.ALLOWED_EMAILS`: comma-separated, each entry trimmed,
 * empty entries ignored. Compared case-insensitively (both sides lower-cased); no wildcards, no domain matching. An
 * empty list allows nobody. An email with any character outside printable ASCII (0x21-0x7E) is refused before
 * lower-casing, because some such characters lower-case to ASCII (the Kelvin sign becomes "k"); so an allowlist entry
 * that itself contains a non-ASCII character can never match.
 */
export function isAllowedEmail(email: string, allowedEmails: string): boolean {
  if (!/^[\x21-\x7e]*$/.test(email)) return false;
  const wanted = email.toLowerCase();
  return allowedEmails
    .split(",")
    .map((entry) => entry.trim())
    .some((entry) => entry !== "" && /^[\x21-\x7e]+$/.test(entry) && entry.toLowerCase() === wanted);
}

/** `POST /auth`: see the top of this file. */
export async function handleAuth(ctx: RequestContext): Promise<Response> {
  const { env, now, fetcher } = ctx.deps;
  const { body } = ctx;
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return errorResponse("invalid-request", undefined, ["body: not an object"]);
  }
  const credential = (body as { credential?: unknown }).credential;
  if (typeof credential !== "string" || credential === "") {
    return errorResponse("invalid-request", undefined, ["credential: not a non-empty string"]);
  }

  const check = await verifyGoogleCredential(credential, { keysUrl: env.GOOGLE_KEYS_URL, clientId: env.GOOGLE_CLIENT_ID }, now(), fetcher);
  if (!check.ok) {
    // The reason goes to the Worker's log only (`wrangler tail`), never to the caller.
    console.warn("sign-in refused:", check.reason);
    return errorResponse(check.reason === "keys-unavailable" ? "internal" : "unauthenticated");
  }
  if (!isAllowedEmail(check.email, env.ALLOWED_EMAILS)) return errorResponse("not-allowed");

  const session = await issueSessionToken(check.email, env.SESSION_SECRET, now());
  const response: AuthResponse = { sessionToken: session.token, expiresAt: session.expiresAt, email: check.email };
  return jsonResponse(response);
}
