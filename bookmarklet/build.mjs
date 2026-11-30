// Bundles the bookmarklet into one self-contained `javascript:` URL, once per app address.
// YouTube's content security policy blocks loading external scripts and its Trusted Types refuse markup strings,
// so everything has to be inline and a bundle that could break those rules fails the build.
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

// One build per place the app lives. The version is recorded in the app's import log.
const BUILDS = [
  { file: "bookmarklet.txt", appAddress: "https://dehrlich122.github.io/youtube-watch-later-ui/", version: "1" },
  { file: "bookmarklet.local.txt", appAddress: "http://localhost:5173/", version: "1-local" },
  // SITE_PORT in e2e/playwright.config.ts
  { file: "bookmarklet.e2e.txt", appAddress: "http://127.0.0.1:4317/", version: "1-e2e" },
];

// What must never be in the shipped script: markup strings and code loading (Trusted Types, the page's CSP), and
// the payload validator (the app validates; shipping it in the link would only make the link longer).
const FORBIDDEN = [
  { pattern: /innerHTML|outerHTML|insertAdjacentHTML/, why: "markup string" },
  { pattern: /\bimport\s*\(/, why: "dynamic import" },
  { pattern: /\beval\s*\(/, why: "eval" },
  { pattern: /not an 11-character video id/, why: "the payload validator" },
];

function checkBundle(file, code) {
  for (const { pattern, why } of FORBIDDEN) {
    if (pattern.test(code)) throw new Error(`${file}: the bundle contains ${why} (${pattern})`);
  }
}

await mkdir(here("./dist"), { recursive: true });
for (const { file, appAddress, version } of BUILDS) {
  const result = await build({
    entryPoints: [here("./src/index.ts")],
    bundle: true,
    minify: true,
    format: "iife",
    target: "es2022",
    write: false,
    define: {
      __APP_ADDRESS__: JSON.stringify(appAddress),
      __BOOKMARKLET_VERSION__: JSON.stringify(version),
    },
  });
  const code = result.outputFiles[0].text.trim();
  checkBundle(file, code);
  const url = `javascript:${encodeURIComponent(code)}`;
  await writeFile(here(`./dist/${file}`), `${url}\n`);
  console.log(`bookmarklet: ${file} ${code.length} bytes of script, ${url.length} characters as a link`);
}
