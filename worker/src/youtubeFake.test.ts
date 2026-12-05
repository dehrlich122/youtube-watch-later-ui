import { describe, expect, it } from "vitest";
import { ENRICH_PASS_SIZE, YOUTUBE_IDS_PER_CALL } from "./youtube";
import { QUOTA_MESSAGE, sampleDetails, scriptedYouTube, UPSTREAM_MESSAGE } from "./youtubeFake";

const ids = (count: number) => Array.from({ length: count }, (_, i) => `v${i}`);

describe("scriptedYouTube", () => {
  it("returns the details it knows and lists every other id as missing, in the order asked", async () => {
    const known = sampleDetails({ viewCount: 7 });
    const client = scriptedYouTube({ details: { b: known, d: sampleDetails() } });
    const result = await client.fetchDetails(["a", "b", "c", "d", "e"]);
    expect(result).toEqual({ ok: true, details: new Map([["b", known], ["d", sampleDetails()]]), missing: ["a", "c", "e"] });
  });

  it("takes its details as a Map as well, and hands out copies", async () => {
    const stored = sampleDetails();
    const client = scriptedYouTube({ details: new Map([["a", stored]]) });
    const result = await client.fetchDetails(["a"]);
    if (!result.ok) throw new Error("expected details");
    (result.details.get("a") as { description: string }).description = "changed";
    expect(stored.description).toBe("An invented description.");
  });

  it("knows nothing by default", async () => {
    expect(await scriptedYouTube({}).fetchDetails(["a"])).toEqual({ ok: true, details: new Map(), missing: ["a"] });
  });

  it.each([
    ["quota", QUOTA_MESSAGE],
    ["upstream", UPSTREAM_MESSAGE],
  ] as const)("fails every call as %s, returning nothing", async (fail, message) => {
    const client = scriptedYouTube({ fail, details: { a: sampleDetails() } });
    expect(await client.fetchDetails(["a"])).toEqual({ ok: false, failure: fail, message });
  });

  it("records each call and splits it into requests of at most 50 ids, as the real client sends them", async () => {
    const client = scriptedYouTube({});
    await client.fetchDetails(ids(120));
    await client.fetchDetails(ids(3));
    await client.fetchDetails([]);
    expect(client.calls.map((call) => call.length)).toEqual([120, 3, 0]);
    expect(client.requests.map((request) => request.length)).toEqual([50, 50, 20, 3]);
    expect(client.requests.flat().slice(0, 120)).toEqual(ids(120));
  });

  it("takes a whole pass in ten requests of 50", async () => {
    const client = scriptedYouTube({});
    await client.fetchDetails(ids(ENRICH_PASS_SIZE));
    expect(client.requests).toHaveLength(ENRICH_PASS_SIZE / YOUTUBE_IDS_PER_CALL);
    expect(client.requests.every((request) => request.length === YOUTUBE_IDS_PER_CALL)).toBe(true);
  });

  it("refuses, as the real client does, more ids than a pass or an id twice", async () => {
    const client = scriptedYouTube({});
    await expect(client.fetchDetails(ids(ENRICH_PASS_SIZE + 1))).rejects.toThrow("at most");
    await expect(client.fetchDetails(["a", "b", "a"])).rejects.toThrow("repeated");
    expect(client.calls).toEqual([]);
  });
});
