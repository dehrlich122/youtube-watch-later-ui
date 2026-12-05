// Test stand-ins for Google's side of sign-in (used by auth.test.ts only): an RSA key pair made
// with `crypto.subtle`, a signer of ID tokens, and a `fetch` that serves a key set the way Google's endpoint does. No
// real key, token or address appears here; every value is invented.
import { base64urlEncode } from "./session";

export const TEST_CLIENT_ID = "client-id.example.com";
export const TEST_KEYS_URL = "https://keys.example.com/certs";

/** An RSA signing key and the public half as Google's key set lists it. */
export interface TestKey {
  kid: string;
  privateKey: CryptoKey;
  publicJwk: JsonWebKey & { kid: string };
}

const RSA = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } as const;

export async function makeTestKey(kid: string): Promise<TestKey> {
  const pair = (await crypto.subtle.generateKey({ ...RSA, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey;
  return { kid, privateKey: pair.privateKey, publicJwk: { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", use: "sig", kid } };
}

const encoder = new TextEncoder();
const part = (value: unknown) => base64urlEncode(encoder.encode(JSON.stringify(value)));

/** The claims of a valid credential at `now`; a test overrides one to break it. */
export function goodClaims(now: Date, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    iss: "https://accounts.google.com",
    aud: TEST_CLIENT_ID,
    exp: Math.floor(now.getTime() / 1000) + 3600,
    email: "alice@example.com",
    email_verified: true,
    ...over,
  };
}

/** A compact JWT signed with `key`; `header` replaces the default header (`alg` "RS256" and the key's `kid`). */
export async function signCredential(key: TestKey, claims: Record<string, unknown>, header: Record<string, unknown> = {}): Promise<string> {
  const signed = `${part({ alg: "RS256", kid: key.kid, ...header })}.${part(claims)}`;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key.privateKey, encoder.encode(signed));
  return `${signed}.${base64urlEncode(new Uint8Array(signature))}`;
}

/** A `fetch` serving `keys` as Google's key set; `calls` counts the requests. `serve` may be replaced to break it. */
export function keySetFetcher(keys: TestKey[], cacheControl?: string) {
  const state = {
    calls: 0,
    keys,
    cacheControl,
    fail: undefined as "network" | "status" | "not-json" | "not-a-key-set" | undefined,
  };
  const fetcher = (async (input: RequestInfo | URL) => {
    state.calls++;
    expectKeysUrl(input);
    if (state.fail === "network") throw new TypeError("network down");
    if (state.fail === "status") return new Response("nope", { status: 500 });
    if (state.fail === "not-json") return new Response("<html>not json</html>");
    const headers: Record<string, string> = state.cacheControl === undefined ? {} : { "Cache-Control": state.cacheControl };
    if (state.fail === "not-a-key-set") return Response.json({ keys: "no" }, { headers });
    return Response.json({ keys: state.keys.map((key) => key.publicJwk) }, { headers });
  }) as typeof fetch;
  return { fetcher, state };
}

function expectKeysUrl(input: RequestInfo | URL): void {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (url !== TEST_KEYS_URL) throw new Error(`unexpected fetch of ${url}`);
}
