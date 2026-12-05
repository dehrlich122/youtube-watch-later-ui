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

// Relative base so the build works under any GitHub Pages sub-path.
export default defineConfig(({ command }) => ({
  base: "./",
  plugins: [react()],
  define: { __BOOKMARKLET_LINK__: JSON.stringify(bookmarkletLink(command)) },
}));
