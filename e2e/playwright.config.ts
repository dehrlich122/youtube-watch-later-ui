import { defineConfig, devices } from "@playwright/test";

// Ports of everything the suite starts itself, all on 127.0.0.1. Specs import them from here. The Worker's own port
// (4319) and its two stand-in addresses (4320) are also in worker/wrangler.e2e.jsonc, and the Worker's allowed origin
// there is the site's port: change one, change the other.
export const SITE_PORT = 4317; // web/dist-e2e: the site built for the local Worker (sign-in on)
export const FIXTURE_PORT = 4318; // bookmarklet/fixtures: the Watch Later page
export const WORKER_PORT = 4319; // the Worker under `wrangler dev`
export const STANDIN_PORT = 4320; // Google's keys, YouTube's videos, and the pool of test accounts
export const SHIPPED_PORT = 4321; // web/dist: the site as `npm run build` makes it (no Worker address, no sign-in)

const server = (command: string, url: string) => ({ command, url, cwd: "..", reuseExistingServer: false, timeout: 120_000 });

// Chromium only. `npm run e2e` builds web/dist-e2e first (e2e/build-site.mjs); `npm run build` must have made web/dist.
export default defineConfig({
  testDir: ".",
  // Next to this file, so e2e/.gitignore covers it (the default is the folder the command runs from).
  outputDir: "./test-results",
  testMatch: "*.spec.ts",
  fullyParallel: true,
  reporter: "list",
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    server(`node e2e/static-server.mjs web/dist-e2e ${SITE_PORT}`, `http://127.0.0.1:${SITE_PORT}/`),
    server(`node e2e/static-server.mjs web/dist ${SHIPPED_PORT}`, `http://127.0.0.1:${SHIPPED_PORT}/`),
    server(`node e2e/static-server.mjs bookmarklet/fixtures ${FIXTURE_PORT}`, `http://127.0.0.1:${FIXTURE_PORT}/watch-later.html`),
    server(`node e2e/standin.mjs ${STANDIN_PORT}`, `http://127.0.0.1:${STANDIN_PORT}/oauth2/v3/certs`),
    // Deletes the simulated KV first, so the run starts with no lists.
    server("node e2e/worker-server.mjs", `http://127.0.0.1:${WORKER_PORT}/health`),
  ],
});
