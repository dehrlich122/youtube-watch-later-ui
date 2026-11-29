import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["{web,worker,bookmarklet}/src/**/*.test.{ts,tsx}"],
  },
});
