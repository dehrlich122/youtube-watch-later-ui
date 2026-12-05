// Which browser origins the Worker answers, and the CORS headers it sends them (M3-1 builds the body).
//
// The rules (the router, `router.ts`, applies them first, before anything else):
// - A request with an `Origin` header that is not in `ALLOWED_ORIGINS` is refused with `not-allowed` (403) and no
//   CORS headers, so the browser also hides the answer from the page.
// - A request with no `Origin` header is not a cross-site browser request (curl, the Worker's own tests): it goes on
//   to the session check like any other, and its response carries no CORS headers.
// - `OPTIONS` (the browser's preflight) from an allowed origin is answered 204 with these headers and no body,
//   before routing or the session check; `OPTIONS` with no `Origin` is `not-found`.
// - Every other response to an allowed origin, errors included, carries these headers.

/** How long a browser may reuse a preflight's answer, in seconds. */
export const PREFLIGHT_MAX_AGE_SECONDS = 86_400;

/**
 * The CORS headers for a request from `origin`, or null when `origin` is not allowed.
 *
 * `allowedOrigins` is `Env.ALLOWED_ORIGINS`: comma-separated, each entry trimmed, empty entries ignored. `origin` is
 * allowed only when it equals one entry exactly (scheme, host and port; case-sensitive, as browsers send it
 * lower-case). "null" and "*" are never allowed, whatever the list says.
 *
 * The headers, for an allowed origin:
 * - `Access-Control-Allow-Origin`: `origin` itself (never "*")
 * - `Access-Control-Allow-Methods`: "GET, POST, PATCH, OPTIONS"
 * - `Access-Control-Allow-Headers`: "Authorization, Content-Type"
 * - `Access-Control-Max-Age`: `PREFLIGHT_MAX_AGE_SECONDS`
 * - `Vary`: "Origin"
 * No `Access-Control-Allow-Credentials`: the session travels in a header, not a cookie.
 */
export function corsHeaders(origin: string, allowedOrigins: string): Record<string, string> | null {
  if (origin === "null" || origin === "*") return null;
  const listed = allowedOrigins
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");
  if (!listed.includes(origin)) return null;
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": String(PREFLIGHT_MAX_AGE_SECONDS),
    Vary: "Origin",
  };
}
