// Runs before every component test (`*.test.tsx`, see vitest.config.ts). Testing Library only unmounts
// between tests by itself when Vitest globals are on, and this repo imports `afterEach` explicitly instead.
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(cleanup);
