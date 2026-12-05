// The Worker's entry: every request goes to the router (`router.ts`) with the live dependencies (`deps.ts`).
import { liveDeps } from "./deps";
import type { Env } from "./env";
import { handleRequest } from "./router";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, liveDeps(env));
  },
} satisfies ExportedHandler<Env>;
