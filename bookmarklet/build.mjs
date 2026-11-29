// Bundles the bookmarklet into one self-contained `javascript:` URL.
// YouTube's content security policy blocks loading external scripts, so
// everything has to be inline.
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

const result = await build({
  entryPoints: [here("./src/index.ts")],
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2022",
  write: false,
});

const code = result.outputFiles[0].text.trim();
await mkdir(here("./dist"), { recursive: true });
await writeFile(here("./dist/bookmarklet.txt"), `javascript:${encodeURIComponent(code)}\n`);
console.log(`bookmarklet: ${code.length} bytes`);
