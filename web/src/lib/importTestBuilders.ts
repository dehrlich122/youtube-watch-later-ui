// Builders for the site's import, storage and import-log tests. The pure ones live in shared, beside the merge they
// were written for, and are passed on from there so there is one copy; the store that refuses everything is the
// browser's own. Every video here is invented.
import type { KeyValueStore } from "./storage";

export { deepFreeze, libraryOf, payloadOf, storedVideo, T0, T1 } from "../../../shared/src/importTestBuilders";

/** A store that refuses everything, as a browser with storage blocked or a full quota does. */
export const refusingStore: KeyValueStore = {
  getItem() {
    throw new Error("storage is blocked");
  },
  setItem() {
    throw new Error("quota is full");
  },
  removeItem() {
    throw new Error("storage is blocked");
  },
};

// A fake Worker for the tests of the synced list: each route answers its steps in turn (the last repeats), and every
// request is noted. A step may be a function that waits for a `gate()` to open.
export type WorkerKey = "GET /library" | "POST /import" | "POST /enrich" | "POST /classify" | "GET /log" | `PATCH /video/${string}`;
export type WorkerAnswer = { status?: number; body: unknown } | "network-error";
export type WorkerStep = WorkerAnswer | (() => Promise<WorkerAnswer>);

/** A gate a test opens when it wants an answer to arrive. */
export function gate() {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { opened, open };
}

/** A fake Worker: `fake` is its `fetch`, `calls` what it was asked, `count` how many times a route was. */
export function worker(script: Partial<Record<WorkerKey, WorkerStep[]>>) {
  const calls: Array<{ key: string; body: unknown; auth: string | null }> = [];
  const used: Record<string, number> = {};
  const fake = (async (url: string, init: RequestInit) => {
    const key = `${init.method} ${new URL(url).pathname}`;
    const headers = init.headers as Record<string, string>;
    calls.push({ key, body: init.body === undefined ? undefined : JSON.parse(init.body as string), auth: headers.Authorization ?? null });
    const steps = script[key as WorkerKey] ?? [{ status: 404, body: { code: "not-found", message: "No such route." } }];
    const step = steps[Math.min(used[key] ?? 0, steps.length - 1)];
    used[key] = (used[key] ?? 0) + 1;
    const answer = typeof step === "function" ? await step() : step;
    if (answer === "network-error") throw new TypeError("failed");
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });
  }) as unknown as typeof fetch;
  return { fake, calls, count: (key: WorkerKey) => calls.filter((call) => call.key === key).length };
}
