// A scripted stand-in for the labeller (`labeller.ts`), for the tests of the labelling pass and of anything else that
// takes `Deps.labeller`. It keeps `Labeller`'s contract: labels on the lists for the ids it answers, an id it does not
// answer left out of the map, ids it was not asked for ignored, one outcome per call (an answer, or a way of not
// answering) and, like the real client, a programming error for no videos, too many, or a repeated id. A script that
// would leave every video of a call out (`unanswered`, `offList`) gives `unusable`, never an `ok` with an empty map:
// the real client does the same, because an answer that labels none of the videos asked for is unusable. It records
// what it was asked.
import { ENERGY_LEVELS, FORMATS, GENRES } from "shared";
import { assertLabellable, type LabelInput, type Labeller, type LabelResult, type VideoLabels } from "./labeller";

/** One way a call can fail to answer; the `LabelResult` it comes to, without its `ok: true` side. */
type LabellerFailure = Exclude<LabelResult, { ok: true }>;

/** What a scripted labeller knows and how it fails. */
export interface LabellerScript {
  /** Labels for chosen ids, in place of the ones worked out from the id. Ids the call does not ask for are ignored. */
  labels?: ReadonlyMap<string, VideoLabels> | Readonly<Record<string, VideoLabels>>;
  /** Ids the labeller leaves out of its answer, as a model that skipped a video does. */
  unanswered?: readonly string[];
  /** Ids the labeller answers with a genre that is not on the list, which `toVideoLabels` refuses: dropped, so absent. */
  offList?: readonly string[];
  /**
   * Fail with this instead of answering: one outcome for every call, or a sequence, one per call in order (the call
   * after the last entry answers normally). `undefined` in a sequence is a call that answers. `{ ok: false, reason:
   * "unusable" }` is an answer that cannot be used; two in a row is what makes the pass mark its videos "failed".
   */
  fail?: LabellerFailure | readonly (LabellerFailure | undefined)[];
}

/** A `Labeller` plus the record of what it was asked. */
export interface ScriptedLabeller extends Labeller {
  /** The ids of each `label` call, in order. */
  readonly calls: string[][];
  /** The inputs of each `label` call, in order, as given. */
  readonly inputs: LabelInput[][];
}

/** A stable hash of `text`, so the labels worked out from an id never change between runs. */
function hashOf(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (Math.imul(hash, 31) + text.charCodeAt(i)) >>> 0;
  return hash;
}

/** The labels a scripted labeller gives `id` when nothing says otherwise: on the lists, and the same every time. */
export function stableLabels(id: string): VideoLabels {
  const hash = hashOf(id);
  return {
    genre: GENRES[hash % GENRES.length],
    subTopics: [`topic ${hash % 10}`, `topic ${hash % 7}`],
    format: FORMATS[Math.floor(hash / 3) % FORMATS.length],
    energy: ENERGY_LEVELS[Math.floor(hash / 5) % ENERGY_LEVELS.length],
    summary: `An invented summary for ${id}.`,
  };
}

export function scriptedLabeller(script: LabellerScript): ScriptedLabeller {
  const chosen = script.labels instanceof Map ? script.labels : new Map(Object.entries(script.labels ?? {}));
  const unanswered = new Set(script.unanswered);
  const offList = new Set(script.offList);
  const calls: string[][] = [];
  const inputs: LabelInput[][] = [];
  return {
    calls,
    inputs,
    async label(videos): Promise<LabelResult> {
      assertLabellable(videos);
      const call = calls.length;
      calls.push(videos.map((video) => video.id));
      inputs.push(structuredClone([...videos]));
      const failure = Array.isArray(script.fail) ? script.fail[call] : script.fail;
      if (failure !== undefined) return structuredClone(failure);

      const labels = new Map<string, VideoLabels>();
      for (const { id } of videos) {
        // An id that is not on the lists is as good as left out: the real client drops it the same way.
        if (unanswered.has(id) || offList.has(id)) continue;
        labels.set(id, structuredClone(chosen.get(id) ?? stableLabels(id)));
      }
      if (labels.size === 0) return { ok: false, reason: "unusable" };
      return { ok: true, labels };
    },
  };
}
