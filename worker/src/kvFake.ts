// An in-memory stand-in for the KV binding, with exactly the methods `storeKv.ts` calls (`KvBinding`): `get`,
// `getWithMetadata` and `put`. It counts the calls (the store's header comment promises how many each route costs)
// and can be told to refuse the next writes the way KV does when one key is written twice within a second.
import type { KvBinding } from "./storeKv";

/** What KV throws for a write to a key written less than a second ago (a 429; the store looks for that number). */
export const KV_RATE_LIMITED_MESSAGE = "KV PUT failed: 429 Too Many Requests";

export class KvFake implements KvBinding {
  private readonly values = new Map<string, { value: string; metadata: unknown }>();
  private refusals = 0;
  /** Reads so far: every `get` and `getWithMetadata`, whether or not the key exists. */
  reads = 0;
  /** Writes that were accepted (a refused `put` is not counted). */
  writes = 0;
  /** Every `put` attempted, in order, with whether KV took it. */
  putLog: Array<[key: string, outcome: "refused" | "accepted"]> = [];

  /** The next `times` calls to `put` throw `KV_RATE_LIMITED_MESSAGE`; later ones succeed. */
  refuseNextPuts(times: number): void {
    this.refusals = times;
  }

  /** Zeroes the counters, keeping what is stored. */
  resetCounts(): void {
    this.reads = 0;
    this.writes = 0;
    this.putLog = [];
  }

  /** Every stored key, sorted. */
  keys(): string[] {
    return [...this.values.keys()].sort();
  }

  async get(key: string, type: "text"): Promise<string | null> {
    void type;
    this.reads++;
    return this.values.get(key)?.value ?? null;
  }

  async getWithMetadata<Metadata = unknown>(
    key: string,
    type: "text",
  ): Promise<{ value: string | null; metadata: Metadata | null }> {
    void type;
    this.reads++;
    const stored = this.values.get(key);
    return { value: stored?.value ?? null, metadata: (stored?.metadata as Metadata | undefined) ?? null };
  }

  async put(key: string, value: string, options?: { metadata?: unknown }): Promise<void> {
    if (this.refusals > 0) {
      this.refusals--;
      this.putLog.push([key, "refused"]);
      throw new Error(KV_RATE_LIMITED_MESSAGE);
    }
    this.writes++;
    this.putLog.push([key, "accepted"]);
    // KV replaces the metadata with each write: a put without any removes the old.
    this.values.set(key, { value, metadata: options?.metadata });
  }
}
