// The stand-in for the outside world, for the end-to-end suite: `node e2e/standin.mjs <port>`. Playwright starts it
// (webServer in playwright.config.ts) and stops it when the run ends. One process for the whole run, on 127.0.0.1.
//
// The local Worker (worker/wrangler.e2e.jsonc) is pointed at it instead of Google and YouTube:
//   GET /oauth2/v3/certs   the JWK set the suite's sign-in credentials are signed with (Google's keys, as a Worker reads them)
//   GET /youtube/v3/videos YouTube's `videos.list`: an invented answer for every id asked about, the same every time,
//                          except for two kinds of id a test can plant in the fixture page by renaming a row (the
//                          ids are the control, so tests running in parallel on the other ids never see it):
//                          `fxtGONE…` is a video YouTube does not know (left out of the answer, as for a deleted
//                          video), and `fxtSLOW…` makes the whole answer wait SLOW_MS, so "Getting details" can be seen.
// And the suite's own steps (never the Worker's) use two more:
//   GET /next-account      the next unused address of the allowed pool, with a credential signed for it. One per call,
//                          never the same twice in a run, so parallel tests and retries never share an account. When the
//                          pool is used up it answers 500 and says so.
//   GET /credential?email= a credential signed for any address (for a test of an address the Worker refuses)
// The pool is the ALLOWED_EMAILS line of worker/wrangler.e2e.vars, so the Worker and the suite cannot disagree.
// Every address, key and value here is invented; the key pair is made fresh each run and never leaves memory.
import { generateKeyPairSync, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";

// Must equal GOOGLE_CLIENT_ID in worker/wrangler.e2e.jsonc (and web/dist-e2e is built with it: e2e/build-site.mjs).
const CLIENT_ID = "e2e-client-id.example.com";
// Must equal YOUTUBE_API_KEY in worker/wrangler.e2e.vars: a request without it is refused, as YouTube would.
const YOUTUBE_KEY = "e2e-not-a-secret-youtube-key";
const KEY_ID = "e2e-key";
const UNKNOWN_PREFIX = "fxtGONE";
const SLOW_PREFIX = "fxtSLOW";
const SLOW_MS = 1500;

const port = Number(process.argv[2]);
if (!port) {
  console.error("usage: node e2e/standin.mjs <port>");
  process.exit(1);
}

const varsFile = readFileSync(new URL("../worker/wrangler.e2e.vars", import.meta.url), "utf8");
const pool = (/^ALLOWED_EMAILS=(.*)$/m.exec(varsFile)?.[1] ?? "")
  .split(",")
  .map((entry) => entry.trim())
  .filter((entry) => entry !== "");
let handedOut = 0;

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: KEY_ID, alg: "RS256", use: "sig" };

const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** A Google ID token for `email`, valid for an hour. */
function credentialFor(email) {
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: "https://accounts.google.com", aud: CLIENT_ID, sub: email, iat: now, exp: now + 3600, email, email_verified: true };
  const signed = `${part({ alg: "RS256", kid: KEY_ID })}.${part(claims)}`;
  return `${signed}.${sign("RSA-SHA256", Buffer.from(signed), privateKey).toString("base64url")}`;
}

/** What `videos.list` gives for one id: details that depend only on the id, so a test can predict them. */
function videoItem(id) {
  let seed = 0;
  for (const character of id) seed = (seed * 31 + character.charCodeAt(0)) % 100_003;
  return {
    id,
    snippet: {
      publishedAt: new Date(Date.UTC(2024, 0, 1) + (seed % 600) * 86_400_000).toISOString(),
      categoryId: "27",
      tags: ["invented", `tag-${seed % 7}`],
      description: `An invented description for ${id}.`,
      defaultAudioLanguage: "en",
    },
    contentDetails: { duration: `PT${1 + (seed % 40)}M${seed % 60}S` },
    statistics: { viewCount: String(1000 + seed) },
    topicDetails: { topicCategories: ["https://en.wikipedia.org/wiki/Knowledge"] },
  };
}

function send(response, status, body, headers = {}) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", ...headers });
  response.end(JSON.stringify(body));
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://localhost");
  if (request.method !== "GET") return send(response, 405, { error: "GET only" });
  switch (url.pathname) {
    case "/oauth2/v3/certs":
      return send(response, 200, { keys: [jwk] }, { "cache-control": "public, max-age=3600" });
    case "/youtube/v3/videos": {
      if (url.searchParams.get("key") !== YOUTUBE_KEY) return send(response, 400, { error: { errors: [{ reason: "keyInvalid" }] } });
      const ids = (url.searchParams.get("id") ?? "").split(",").filter((id) => id !== "");
      const reply = () => send(response, 200, { items: ids.filter((id) => !id.startsWith(UNKNOWN_PREFIX)).map(videoItem) });
      if (ids.some((id) => id.startsWith(SLOW_PREFIX))) setTimeout(reply, SLOW_MS);
      else reply();
      return;
    }
    case "/next-account": {
      if (handedOut >= pool.length) {
        return send(response, 500, { error: `The pool of ${pool.length} test accounts is used up: add more to ALLOWED_EMAILS in worker/wrangler.e2e.vars.` });
      }
      const email = pool[handedOut++];
      return send(response, 200, { email, credential: credentialFor(email) });
    }
    case "/credential": {
      const email = url.searchParams.get("email") ?? "";
      return email === "" ? send(response, 400, { error: "email is required" }) : send(response, 200, { email, credential: credentialFor(email) });
    }
    default:
      return send(response, 404, { error: "not found" });
  }
});

server.listen(port, "127.0.0.1");
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.close(() => process.exit(0)));
