// Every request goes through `handleRequest`, which applies the checks in this fixed order and nowhere else:
// 1. Origin (`cors.ts`): an `Origin` header that is not allowed is `not-allowed` with no CORS headers. An allowed
//    origin's `OPTIONS` preflight is answered 204 here. From here on, every answer to an allowed origin carries its
//    CORS headers, errors included.
// 2. Route: the method and path must be one of `API_ROUTES`, else `not-found` (an unknown path and a known path with
//    the wrong method alike).
// 3. Session (every route but `health` and `auth`; `session.ts`): no valid, unexpired token is `unauthenticated`;
//    then the token's email must still be on the allowlist (`isAllowedEmail`, `auth.ts`), else `not-allowed`.
// 4. Body (`auth`, `import`, `video` only): it must parse as JSON, else `invalid-request` ("body: not JSON"). The
//    handler validates its shape.
// 5. The route's handler. Anything thrown on the way (a stub, a KV failure, a bug) is `internal`, with no detail in
//    the response; the error's name and message go to the Worker's log (`wrangler tail`) only.
import { API_ROUTES, type ApiRoute, type HealthResponse, SESSION_HEADER } from "shared";
import { handleAuth, isAllowedEmail } from "./auth";
import { corsHeaders } from "./cors";
import type { AccountContext, Deps, RequestContext } from "./deps";
import { handleClassify } from "./classify";
import { handleEnrich } from "./enrich";
import { errorResponse, jsonResponse } from "./errors";
import { handleImport, handleLibrary, handleVideoPatch } from "./library";
import { handleLog } from "./log";
import { readSessionToken } from "./session";

/** The routes answered without a session. */
type PublicRoute = "health" | "auth";
const PUBLIC_ROUTES: ReadonlySet<ApiRoute> = new Set<PublicRoute>(["health", "auth"]);

/** The routes that take a JSON body. */
const BODY_ROUTES: ReadonlySet<ApiRoute> = new Set<ApiRoute>(["auth", "import", "video"]);

/** One handler per route; the public ones get no account. */
export type Handlers = {
  [R in ApiRoute]: (ctx: R extends PublicRoute ? RequestContext : AccountContext) => Promise<Response>;
};

/** `GET /health`. */
async function handleHealth(): Promise<Response> {
  const body: HealthResponse = { ok: true };
  return jsonResponse(body);
}

export const HANDLERS: Handlers = {
  health: handleHealth,
  auth: handleAuth,
  library: handleLibrary,
  import: handleImport,
  enrich: handleEnrich,
  classify: handleClassify,
  video: handleVideoPatch,
  log: handleLog,
};

/** The route `method` and `pathname` name, with the path's parameters (decoded), or null. */
export function matchRoute(method: string, pathname: string): { route: ApiRoute; params: Record<string, string> } | null {
  const parts = pathname.split("/");
  for (const route of Object.keys(API_ROUTES) as ApiRoute[]) {
    const spec = API_ROUTES[route];
    if (spec.method !== method) continue;
    const pattern = spec.path.split("/");
    if (pattern.length !== parts.length) continue;
    const params: Record<string, string> = {};
    const matches = pattern.every((segment, i) => {
      if (!segment.startsWith(":")) return segment === parts[i];
      if (parts[i] === "") return false;
      try {
        params[segment.slice(1)] = decodeURIComponent(parts[i]);
        return true;
      } catch {
        return false;
      }
    });
    if (matches) return { route, params };
  }
  return null;
}

/** Answers one request; see the order of checks at the top of this file. `handlers` is for tests only. */
export async function handleRequest(request: Request, deps: Deps, handlers: Handlers = HANDLERS): Promise<Response> {
  let cors: Record<string, string> | null = null;
  let response: Response;
  try {
    const origin = request.headers.get("Origin");
    if (origin !== null) {
      cors = corsHeaders(origin, deps.env.ALLOWED_ORIGINS);
      if (cors === null) return errorResponse("not-allowed", "This site may not use this server.");
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    }
    response = await route(request, deps, handlers);
  } catch (error) {
    console.error("request failed:", error instanceof Error ? `${error.name}: ${error.message}` : "non-error thrown");
    response = errorResponse("internal");
  }
  if (cors === null) return response;
  const withCors = new Response(response.body, response);
  for (const [name, value] of Object.entries(cors)) withCors.headers.set(name, value);
  return withCors;
}

async function route(request: Request, deps: Deps, handlers: Handlers): Promise<Response> {
  const url = new URL(request.url);
  const match = matchRoute(request.method, url.pathname);
  if (match === null) return errorResponse("not-found");

  let email: string | undefined;
  if (!PUBLIC_ROUTES.has(match.route)) {
    const { env } = deps;
    const session = await readSessionToken(request.headers.get(SESSION_HEADER), env.SESSION_SECRET, deps.now());
    if (!session.ok) return errorResponse("unauthenticated");
    if (!isAllowedEmail(session.email, env.ALLOWED_EMAILS)) return errorResponse("not-allowed");
    email = session.email;
  }

  let body: unknown;
  if (BODY_ROUTES.has(match.route)) {
    try {
      body = JSON.parse(await request.text());
    } catch {
      return errorResponse("invalid-request", undefined, ["body: not JSON"]);
    }
  }

  const ctx: RequestContext = { request, deps, body };
  switch (match.route) {
    case "health":
    case "auth":
      return handlers[match.route](ctx);
    default:
      return handlers[match.route]({ ...ctx, email: email as string, params: match.params });
  }
}
