// Builds the copy of the site the end-to-end suite serves on port 4317: `node e2e/build-site.mjs` (the `e2e` script runs
// it first). It is the shipped site plus the two build-time values that switch sign-in on, pointed at the suite's local
// Worker, in web/dist-e2e. `npm run build` makes web/dist, which has no Worker address and so no sign-in; the suite serves
// that one on port 4321 to check exactly that. The bookmarklet's link is read from bookmarklet/dist, so run
// `npm run build` first.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const webDirectory = fileURLToPath(new URL("../web/", import.meta.url));
const viteDirectory = dirname(createRequire(join(webDirectory, "package.json")).resolve("vite/package.json"));

const result = spawnSync(process.execPath, [join(viteDirectory, "bin", "vite.js"), "build", "--outDir", "dist-e2e", "--emptyOutDir"], {
  cwd: webDirectory,
  stdio: "inherit",
  env: {
    ...process.env,
    // The Worker's address (worker/wrangler.e2e.jsonc, "dev.port") and its GOOGLE_CLIENT_ID; both are public values.
    WLO_WORKER_URL: "http://127.0.0.1:4319",
    WLO_GOOGLE_CLIENT_ID: "e2e-client-id.example.com",
  },
});
process.exit(result.status ?? 1);
