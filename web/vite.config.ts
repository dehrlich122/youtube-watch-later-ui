import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * The bookmarklet's one-line `javascript:` URL, built by `npm run build -w bookmarklet`: the Pages build for
 * `vite build`, the local build (http://localhost:5173/) for the dev server. Empty when the file is not there, and
 * the Import page then says the link is not available.
 */
function bookmarkletLink(command: "build" | "serve"): string {
  const file = command === "build" ? "bookmarklet.txt" : "bookmarklet.local.txt";
  try {
    return readFileSync(new URL(`../bookmarklet/dist/${file}`, import.meta.url), "utf8").trim();
  } catch {
    return "";
  }
}

/** Google's public Client ID for sign-in (not a secret); WLO_GOOGLE_CLIENT_ID at build time overrides it. */
const GOOGLE_CLIENT_ID =
  process.env.WLO_GOOGLE_CLIENT_ID || "600382909287-1rq5s4c693m479ir5qdjejjbcsiiga06.apps.googleusercontent.com";

/** The Worker's address: WLO_WORKER_URL at build time; the local Worker for the dev server; otherwise empty (no sign-in). */
function workerUrl(command: "build" | "serve"): string {
  return process.env.WLO_WORKER_URL || (command === "serve" ? "http://localhost:8787" : "");
}

// Relative base so the build works under any GitHub Pages sub-path.
export default defineConfig(({ command }) => ({
  base: "./",
  plugins: [react()],
  define: {
    __BOOKMARKLET_LINK__: JSON.stringify(bookmarkletLink(command)),
    __GOOGLE_CLIENT_ID__: JSON.stringify(GOOGLE_CLIENT_ID),
    __WORKER_URL__: JSON.stringify(workerUrl(command)),
  },
}));
