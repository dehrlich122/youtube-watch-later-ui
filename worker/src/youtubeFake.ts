// A scripted stand-in for the YouTube client (`youtube.ts`), for the tests of the enrichment pass (M3-3) and of
// anything else that takes `Deps.youtube`. It keeps `YouTubeClient`'s contract: details for the ids it knows, every
// other asked id reported as missing in the order asked, one failure kind at a time (quota, or anything else
// upstream) and, like the real client, a programming error for more ids than a pass may ask or for a repeated id. It
// records what it was asked, so a test can assert what the real client would have sent: one `videos.list` call per
// `YOUTUBE_IDS_PER_CALL` ids.
import type { YouTubeDetails } from "shared";
import { ENRICH_PASS_SIZE, YOUTUBE_IDS_PER_CALL, type YouTubeClient, type YouTubeFetch } from "./youtube";

/** What a scripted client knows and how it fails. */
export interface YouTubeScript {
  /** Details for the ids YouTube knows about; any other id is reported missing (deleted or private). */
  details?: ReadonlyMap<string, YouTubeDetails> | Readonly<Record<string, YouTubeDetails>>;
  /** Fail every call this way instead (nothing is returned, as the client's contract says). */
  fail?: "quota" | "upstream";
}

/** The plain words a failure carries; they never hold a key, a URL or YouTube's own text. */
export const QUOTA_MESSAGE = "YouTube's daily limit for this app is used up. Please try again tomorrow.";
export const UPSTREAM_MESSAGE = "YouTube could not be reached. Please try again later.";

/** A `YouTubeClient` plus the record of what it was asked. */
export interface ScriptedYouTube extends YouTubeClient {
  /** The ids of each `fetchDetails` call, in order. */
  readonly calls: string[][];
  /** The ids of each simulated `videos.list` request, in order: every call split into groups of 50. */
  readonly requests: string[][];
}

/** One video's details, with `over` replacing any field. Every value is invented. */
export function sampleDetails(over: Partial<YouTubeDetails> = {}): YouTubeDetails {
  return {
    uploadedAt: "2021-03-04T05:06:07.000Z",
    lengthSeconds: 900,
    categoryId: "27",
    tags: ["sample", "invented"],
    description: "An invented description.",
    viewCount: 4200,
    language: "en",
    topicCategories: ["https://en.wikipedia.org/wiki/Knowledge"],
    ...over,
  };
}

export function scriptedYouTube(script: YouTubeScript): ScriptedYouTube {
  const known =
    script.details instanceof Map ? script.details : new Map(Object.entries(script.details ?? {}));
  const calls: string[][] = [];
  const requests: string[][] = [];
  return {
    calls,
    requests,
    async fetchDetails(ids): Promise<YouTubeFetch> {
      if (ids.length > ENRICH_PASS_SIZE) throw new Error(`fetchDetails: ${ids.length} ids, at most ${ENRICH_PASS_SIZE}`);
      if (new Set(ids).size !== ids.length) throw new Error("fetchDetails: an id is repeated");
      calls.push([...ids]);
      for (let i = 0; i < ids.length; i += YOUTUBE_IDS_PER_CALL) requests.push(ids.slice(i, i + YOUTUBE_IDS_PER_CALL));
      if (script.fail === "quota") return { ok: false, failure: "quota", message: QUOTA_MESSAGE };
      if (script.fail === "upstream") return { ok: false, failure: "upstream", message: UPSTREAM_MESSAGE };
      const details = new Map<string, YouTubeDetails>();
      const missing: string[] = [];
      for (const id of ids) {
        const found = known.get(id);
        if (found === undefined) missing.push(id);
        else details.set(id, structuredClone(found));
      }
      return { ok: true, details, missing };
    },
  };
}
