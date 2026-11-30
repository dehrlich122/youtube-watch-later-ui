import { defineConfig } from "vitest/config";

// Two projects, told apart by file extension: `*.test.ts` runs in Node (shared, the Worker, the bookmarklet and
// the site's pure modules); `*.test.tsx` is a component test and runs in jsdom, which only the site has.
export default defineConfig({
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          environment: "node",
          include: ["{shared,web,worker,bookmarklet}/src/**/*.test.ts", "bookmarklet/fixtures/*.test.ts"],
          // Vitest blanks CSS by default; the token check in web/src/lib/contract.test.ts reads tokens.css.
          css: { include: [/tokens\.css/] },
        },
      },
      {
        extends: true,
        test: {
          name: "dom",
          environment: "jsdom",
          include: ["web/src/**/*.test.tsx"],
          setupFiles: ["web/src/testSetup.ts"],
        },
      },
    ],
  },
});
