import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";

const BUILD = fileURLToPath(new URL("../build.mjs", import.meta.url));
const DIST = (file: string) => fileURLToPath(new URL(`../dist/${file}`, import.meta.url));

const EXPECTED = [
  { file: "bookmarklet.txt", address: "https://dehrlich122.github.io/youtube-watch-later-ui/", version: "1" },
  { file: "bookmarklet.local.txt", address: "http://localhost:5173/", version: "1-local" },
  { file: "bookmarklet.e2e.txt", address: "http://127.0.0.1:4317/", version: "1-e2e" },
];

function read(file: string): { url: string; code: string } {
  const url = readFileSync(DIST(file), "utf8").trim();
  return { url, code: decodeURIComponent(url.slice("javascript:".length)) };
}

describe("the build", () => {
  beforeAll(() => {
    execFileSync(process.execPath, [BUILD], { stdio: "pipe" });
  }, 30_000);

  it.each(EXPECTED)("writes $file as one javascript: URL with the address and version built in", ({ file, address, version }) => {
    const { url, code } = read(file);
    expect(url.startsWith("javascript:")).toBe(true);
    expect(url).not.toMatch(/\s/);
    expect(code).toContain(JSON.stringify(address));
    expect(code).toContain(JSON.stringify(version));
    expect(code).not.toContain("__APP_ADDRESS__");
    expect(code).not.toContain("__BOOKMARKLET_VERSION__");
  });

  it.each(EXPECTED)("keeps $file free of markup strings, dynamic import, eval and the validator", ({ file }) => {
    const { code } = read(file);
    expect(code).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML/);
    expect(code).not.toMatch(/\bimport\s*\(/);
    expect(code).not.toMatch(/\beval\s*\(/);
    expect(code).not.toContain("not an 11-character video id");
  });

  it("holds no other app address in a build than its own", () => {
    const { code } = read("bookmarklet.txt");
    expect(code).not.toContain("localhost");
    expect(code).not.toContain("4317");
  });
});
