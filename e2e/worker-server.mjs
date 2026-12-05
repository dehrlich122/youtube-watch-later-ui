// The Worker for the end-to-end suite: `node e2e/worker-server.mjs`. Playwright starts it (webServer in
// playwright.config.ts) and stops it when the run ends. It listens on 127.0.0.1:4319, ready when GET /health answers.
//
// It starts from empty storage: the simulated KV from the last run is deleted first, so no run sees an earlier one's
// lists. How it is configured, and why `wrangler dev` must run with worker/ as its working directory, is in the header
// of worker/wrangler.e2e.jsonc.
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const workerDirectory = fileURLToPath(new URL("../worker/", import.meta.url));
// The package's exports map does not list its bin, so find the package and go to the file.
const wrangler = join(dirname(createRequire(import.meta.url).resolve("wrangler/package.json")), "bin", "wrangler.js");

const state = ".wrangler/e2e-state";
rmSync(new URL(`../worker/${state}`, import.meta.url), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

const child = spawn(
  process.execPath,
  [wrangler, "dev", "-c", "wrangler.e2e.jsonc", "--env-file", "wrangler.e2e.vars", "--persist-to", state],
  { cwd: workerDirectory, stdio: "inherit", env: { ...process.env, WRANGLER_SEND_METRICS: "false" } },
);
child.on("exit", (code) => process.exit(code ?? 1));
// Playwright stops this process and its children together; this is for a plain Ctrl-C.
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill());
