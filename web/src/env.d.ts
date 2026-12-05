/** The deployed or local bookmarklet's `javascript:` text, put in by vite.config.ts; empty when it was not built. */
declare const __BOOKMARKLET_LINK__: string;

/** Google's public Client ID for sign-in, put in by vite.config.ts (not a secret). */
declare const __GOOGLE_CLIENT_ID__: string;

/** The Worker's address, put in by vite.config.ts; empty when there is none, and the app then has no sign-in. */
declare const __WORKER_URL__: string;
