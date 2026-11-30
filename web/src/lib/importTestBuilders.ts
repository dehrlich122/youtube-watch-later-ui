// Builders shared by the import, storage and import-log tests. Every video here is invented.
import type { ExportedVideo, ExportPayload, Library, Video } from "shared";
import type { KeyValueStore } from "./storage";

export const T0 = "2026-01-01T00:00:00.000Z";
export const T1 = "2026-01-08T00:00:00.000Z";
export const T2 = "2026-01-15T00:00:00.000Z";

/** A row as the bookmarklet reads it. `position` is filled in by `payloadOf` from the row's place in the list. */
export type Row = Partial<ExportedVideo> & { id: string };

/** A payload whose rows are numbered from 1 in the order given, each with a title of its own unless `row` gives one. */
export function payloadOf(rows: Row[], over: Partial<ExportPayload> = {}): ExportPayload {
  return {
    version: 1,
    exportedAt: T0,
    bookmarkletVersion: "1",
    pagePath: "/playlist?list=WL",
    scrapeMs: 1200,
    hiddenUnavailableCount: 0,
    videos: rows.map((row, i) => ({ title: `Title of ${row.id}`, position: i + 1, unavailable: false, ...row })),
    ...over,
  };
}

/** A video as an earlier import stored it. */
export function storedVideo(id: string, over: Partial<Video> = {}): Video {
  return { id, title: `Title of ${id}`, firstSeenAt: T0, watched: false, hidden: false, ...over };
}

export function libraryOf(videos: Video[], over: Partial<Library> = {}): Library {
  return { videos, updatedAt: T0, lastImportedAt: T0, ...over };
}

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

/** Freezes a value and everything inside it, so code that changes its input throws in the test. */
export function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
}
