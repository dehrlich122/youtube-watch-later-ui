// What every handler is given: the Worker's configuration and its four outside dependencies (storage, YouTube, the
// labeller, and `fetch` for Google's keys), so a test can swap each for a stand-in. `liveDeps` builds the real ones;
// tests build their own with `openMemoryStore`, `scriptedYouTube`, `scriptedLabeller` and a fetch that never leaves
// the machine.
import type { Env } from "./env";
import { type Labeller, PLACEHOLDER_LABELLER } from "./labeller";
import type { AccountStore } from "./store";
import { openKvStore } from "./storeKv";
import { createYouTubeClient, type YouTubeClient } from "./youtube";

export interface Deps {
  env: Env;
  /** The current time; a test fixes it. */
  now: () => Date;
  /** Opens the store of the account with this email (`store.ts`). */
  openStore: (email: string) => Promise<AccountStore>;
  youtube: YouTubeClient;
  /** Labels videos for `POST /classify` (`labeller.ts`). */
  labeller: Labeller;
  /** `fetch` for Google's key set (`auth.ts`). */
  fetcher: typeof fetch;
}

/** What a handler of a route without a session (`health`, `auth`) gets. */
export interface RequestContext {
  request: Request;
  deps: Deps;
  /** The body parsed as JSON for a route that takes one (`auth`, `import`, `video`); undefined for the others. */
  body: unknown;
}

/** What a handler of every other route gets: the session's account and the path's parameters. */
export interface AccountContext extends RequestContext {
  /** The signed-in account's email, from a valid session token, on the allowlist. */
  email: string;
  /** The path's parameters: `id` for `PATCH /video/:id` (decoded), none for the others. */
  params: Readonly<Record<string, string>>;
}

/** The dependencies of the deployed Worker (and of `wrangler dev`). */
export function liveDeps(env: Env): Deps {
  return {
    env,
    now: () => new Date(),
    openStore: (email) => openKvStore(env.STORE, email),
    youtube: createYouTubeClient({ apiBase: env.YOUTUBE_API_BASE, apiKey: env.YOUTUBE_API_KEY }, fetch),
    // Until the real client exists (M4), a labeller that is always busy: no video is ever marked "failed" without one.
    labeller: PLACEHOLDER_LABELLER,
    fetcher: fetch,
  };
}
