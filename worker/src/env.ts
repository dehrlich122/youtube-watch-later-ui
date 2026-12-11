// What the Worker is given by Cloudflare: its secrets, its storage binding and its public configuration.
//
// Where each value comes from:
// - Secrets: `wrangler secret put <NAME>` for the deployed Worker (the owner types the value; nobody else sees it),
//   `worker/.dev.vars` for `npm run dev:worker` (gitignored; `worker/.dev.vars.example` lists the names).
// - Public vars: `vars` in `worker/wrangler.jsonc` for the deployed Worker and for `npm run dev:worker`;
//   `worker/wrangler.e2e.jsonc` for the end-to-end suite, which points the upstreams at local stand-ins and allows
//   the suite's site origin. Nothing here is a secret, and the deployed config never holds a test value.
// - `STORE`: the KV namespace bound in `kv_namespaces` (simulated on disk by `wrangler dev`).
//
// Every value is a string (Cloudflare passes vars and secrets as strings); lists are comma-separated.

/** The model the labelling client asks for when `GEMINI_MODEL` is not set. */
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

/** Where the labelling client sends its calls when `GEMINI_API_BASE` is not set. */
export const DEFAULT_GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta";

export interface Env {
  /** SECRET. The YouTube Data API v3 key (restricted to that API). Used only by the YouTube client (`youtube.ts`). */
  YOUTUBE_API_KEY: string;
  /** SECRET, M4. The Gemini key; absent until the owner sets it. Used only by the labelling client. */
  GEMINI_API_KEY?: string;
  /** PUBLIC, optional. The Gemini model the labelling client asks for; `DEFAULT_GEMINI_MODEL` when absent. */
  GEMINI_MODEL?: string;
  /**
   * PUBLIC, optional. The Gemini API base address, without a trailing slash; `DEFAULT_GEMINI_API_BASE` when absent. A
   * stand-in in the end-to-end suite.
   */
  GEMINI_API_BASE?: string;
  /**
   * SECRET (not a credential, but personal addresses that must not reach the public repo). The Google accounts that
   * may sign in, comma-separated, e.g. "first@example.com, second@example.com"; compared case-insensitively.
   */
  ALLOWED_EMAILS: string;
  /** SECRET. A long random string; the key of the HMAC that signs session tokens (`session.ts`). */
  SESSION_SECRET: string;
  /**
   * The KV namespace holding every account's data (layout in `store.ts`). Binding name `STORE` in `wrangler.jsonc`.
   * Not a secret; the namespace id in the config is a placeholder until the orchestrator creates it.
   */
  STORE: KVNamespace;
  /** PUBLIC. The Google OAuth Client ID: a Google credential's `aud` must equal it (`auth.ts`). */
  GOOGLE_CLIENT_ID: string;
  /**
   * PUBLIC. The browser origins the Worker answers, comma-separated, exact match (scheme, host and port, no path or
   * trailing slash), e.g. "https://dehrlich122.github.io,http://localhost:5173" (`cors.ts`).
   */
  ALLOWED_ORIGINS: string;
  /** PUBLIC. Where Google's public signing keys are fetched from (a JWK set); a stand-in in the end-to-end suite. */
  GOOGLE_KEYS_URL: string;
  /**
   * PUBLIC. The YouTube Data API v3 base address, without a trailing slash, e.g.
   * "https://www.googleapis.com/youtube/v3"; the client appends "/videos". A stand-in in the end-to-end suite.
   */
  YOUTUBE_API_BASE: string;
}
