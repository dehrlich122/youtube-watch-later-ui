import { defineConfig, devices } from "@playwright/test";

// Ports for the two static servers the suite starts itself. Specs import them from here.
export const SITE_PORT = 4317;
export const FIXTURE_PORT = 4318;

// Chromium only. `npm run e2e` runs it after `npm run build`, so web/dist exists.
export default defineConfig({
  testDir: ".",
  // Next to this file, so e2e/.gitignore covers it (the default is the folder the command runs from).
  outputDir: "./test-results",
  testMatch: "*.spec.ts",
  fullyParallel: true,
  reporter: "list",
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: `node e2e/static-server.mjs web/dist ${SITE_PORT}`,
      url: `http://127.0.0.1:${SITE_PORT}/`,
      cwd: "..",
      reuseExistingServer: false,
    },
    {
      command: `node e2e/static-server.mjs bookmarklet/fixtures ${FIXTURE_PORT}`,
      url: `http://127.0.0.1:${FIXTURE_PORT}/watch-later.html`,
      cwd: "..",
      reuseExistingServer: false,
    },
  ],
});
