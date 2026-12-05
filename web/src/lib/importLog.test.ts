import type { ExportPayload, Library } from "shared";
import { describe, expect, it } from "vitest";
import { mergeImport } from "./import";
import {
  appendImportLogEntry,
  clearImportLog,
  emptyImportLog,
  IMPORT_LOG_STORAGE_KEY,
  IMPORT_LOG_VERSION,
  type ImportLog,
  loadImportLog,
  rebuildLoggedList,
  saveImportLog,
  serialiseImportLog,
} from "./importLog";
import { deepFreeze, libraryOf, payloadOf, type Row, refusingStore, storedVideo, T0 } from "./importTestBuilders";
import { LIBRARY_STORAGE_KEY, memoryStore } from "./storage";

/** The time of import number `i`: one day apart. */
const at = (i: number) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString();

/**
 * Runs the payloads through merge and log in turn, as the Import page will; the list is forgotten before each index in
 * `forgetAt`, and the log entry is never saved for each index in `lostAt` (the library still is, as when the browser's
 * storage quota runs out between the two saves).
 */
function runImports(payloads: ExportPayload[], forgetAt: number[] = [], lostAt: number[] = []): ImportLog {
  let stored: Library | null = null;
  let log = emptyImportLog();
  payloads.forEach((payload, i) => {
    if (forgetAt.includes(i)) stored = null;
    const result = mergeImport(stored, payload, at(i));
    if (!lostAt.includes(i)) log = appendImportLogEntry(log, payload, result, i % 2 === 0 ? "tab" : "paste");
    stored = result.library;
  });
  return log;
}

function expectLossFree(log: ImportLog, payloads: ExportPayload[]) {
  payloads.forEach((payload, i) => {
    expect(rebuildLoggedList(log, i), `entry ${i}`).toStrictEqual(payload.videos);
  });
}

/** Seven imports that add, remove, bring back, rename, re-channel, clear a field and reorder videos. */
function scriptedImports(): ExportPayload[] {
  const full = (id: string): Row => ({ id, channelName: `Chan ${id}`, channelId: `UC${id}`, lengthSeconds: 600 });
  return [
    payloadOf(["a", "b", "c", "d", "e"].map(full)),
    // f added at the front, b removed: every position moves
    payloadOf([full("f"), full("a"), full("c"), full("d"), full("e")]),
    // b back from the archive; a renamed; c loses its channel name; d moves channel; e and a swap
    payloadOf([
      full("f"),
      full("e"),
      { id: "c", channelId: "UCc", lengthSeconds: 600 },
      { ...full("d"), channelId: "UCother" },
      { ...full("a"), title: "A renamed title" },
      full("b"),
    ]),
    // e unavailable, c gains a length, f gone
    payloadOf([{ ...full("e"), unavailable: true }, { id: "c", lengthSeconds: 700 }, full("d"), full("a"), full("b")]),
    // e available again, length lost on d, reversed order, headerCount and hidden rows
    payloadOf([full("b"), full("a"), { id: "d", channelName: "Chan d" }, { id: "c", lengthSeconds: 700 }, full("e")], {
      headerCount: 7,
      hiddenUnavailableCount: 2,
    }),
    // nearly everything gone, two new
    payloadOf([full("g"), full("e"), full("h")]),
    // empty list
    payloadOf([]),
  ];
}

/** A small deterministic generator, so the property test is the same on every run. */
function seeded(seed: number) {
  let state = seed;
  const next = () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
  return {
    chance: (p: number) => next() < p,
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)] as T,
  };
}

function randomImports(seed: number, count: number): ExportPayload[] {
  const random = seeded(seed);
  const pool = Array.from({ length: 14 }, (_, i) => `v${i}`);
  const known = new Map<string, Row>();
  return Array.from({ length: count }, () => {
    const ids = pool.filter(() => random.chance(0.6));
    const rows = ids.map((id) => {
      const row: Row = { ...(known.get(id) ?? { id }) };
      if (random.chance(0.3)) row.title = random.pick(["One", "Two", "Three"]);
      if (random.chance(0.3)) {
        if (random.chance(0.5)) delete row.channelName;
        else row.channelName = random.pick(["X", "Y", "Z"]);
      }
      if (random.chance(0.2)) {
        if (random.chance(0.5)) delete row.channelId;
        else row.channelId = random.pick(["UC1", "UC2"]);
      }
      if (random.chance(0.2)) {
        if (random.chance(0.5)) delete row.lengthSeconds;
        else row.lengthSeconds = random.pick([30, 600, 4000]);
      }
      if (random.chance(0.2)) row.unavailable = !row.unavailable;
      known.set(id, row);
      return row;
    });
    for (let i = rows.length - 1; i > 0; i -= 1) {
      if (random.chance(0.3)) {
        const j = Math.floor(random.chance(0.5) ? i / 2 : i - 1);
        [rows[i], rows[j]] = [rows[j] as Row, rows[i] as Row];
      }
    }
    return payloadOf(rows);
  });
}

describe("appendImportLogEntry: which kind of entry", () => {
  it("writes a full entry, with the videos as read, when the log is empty", () => {
    const payload = payloadOf([{ id: "a", channelName: "X" }, { id: "b", unavailable: true }], { headerCount: 3 });
    const result = mergeImport(null, payload, at(0));
    const log = appendImportLogEntry(emptyImportLog(), payload, result, "tab");

    expect(log.version).toBe(IMPORT_LOG_VERSION);
    expect(log.entries).toEqual([
      {
        kind: "full",
        importedAt: at(0),
        bookmarkletVersion: "1",
        pagePath: "/playlist?list=WL",
        scrapeMs: 1200,
        headerCount: 3,
        hiddenUnavailableCount: 0,
        via: "tab",
        summary: result.summary,
        videos: payload.videos,
      },
    ]);
  });

  it("leaves headerCount out of the entry when the payload has none", () => {
    const payload = payloadOf([{ id: "a" }]);
    const log = appendImportLogEntry(emptyImportLog(), payload, mergeImport(null, payload, at(0)), "paste");
    expect(log.entries[0]).not.toHaveProperty("headerCount");
    expect(log.entries[0]?.via).toBe("paste");
  });

  it("writes a full entry when the log has entries but there was no stored list (result.first)", () => {
    const [first, second] = [payloadOf([{ id: "a" }]), payloadOf([{ id: "b" }])];
    const one = appendImportLogEntry(
      emptyImportLog(),
      first as ExportPayload,
      mergeImport(null, first as ExportPayload, at(0)),
      "tab",
    );
    const two = appendImportLogEntry(one, second as ExportPayload, mergeImport(null, second as ExportPayload, at(1)), "tab");
    expect(two.entries.map((entry) => entry.kind)).toEqual(["full", "full"]);
  });

  it("writes a full entry when the library was kept but the log was cleared", () => {
    const stored = libraryOf([storedVideo("a", { position: 1 })]);
    const payload = payloadOf([{ id: "a" }, { id: "b" }]);
    const log = appendImportLogEntry(emptyImportLog(), payload, mergeImport(stored, payload, at(1)), "tab");
    expect(log.entries[0]).toMatchObject({ kind: "full", videos: payload.videos });
  });

  it("writes a full entry when the log's last entry is not the import the stored list came from (an entry was lost)", () => {
    const payloads = [
      payloadOf([{ id: "a" }, { id: "b" }]),
      payloadOf([{ id: "b" }]),
      payloadOf([{ id: "b" }, { id: "c" }]),
    ];
    // the second import's library was saved, but its log entry was not
    const log = runImports(payloads, [], [1]);

    expect(log.entries.map((entry) => [entry.kind, entry.importedAt])).toEqual([
      ["full", at(0)],
      ["full", at(2)],
    ]);
    expect(rebuildLoggedList(log, 0)).toStrictEqual(payloads[0]?.videos);
    expect(rebuildLoggedList(log, 1)).toStrictEqual(payloads[2]?.videos);
  });

  it("writes a changes entry only when the last entry's importedAt is the result's previousImportedAt", () => {
    const [p0, p1] = [payloadOf([{ id: "a" }]), payloadOf([{ id: "a" }, { id: "b" }])] as [ExportPayload, ExportPayload];
    const first = mergeImport(null, p0, at(0));
    const log = appendImportLogEntry(emptyImportLog(), p0, first, "tab");
    const second = mergeImport(first.library, p1, at(1));

    expect(appendImportLogEntry(log, p1, second, "tab").entries[1]?.kind).toBe("changes");
    expect(appendImportLogEntry(log, p1, { ...second, previousImportedAt: at(5) }, "tab").entries[1]?.kind).toBe("full");
    const { previousImportedAt: _, ...unknownPrevious } = second;
    expect(appendImportLogEntry(log, p1, unknownPrevious, "tab").entries[1]?.kind).toBe("full");
  });

  it("writes a changes entry otherwise, from the result's added, removed and changed", () => {
    const [p0, p1] = [
      payloadOf([
        { id: "a", channelName: "X", unavailable: true },
        { id: "b", channelName: "Y" },
        { id: "c", channelName: "Z" },
      ]),
      payloadOf([{ id: "new", unavailable: true }, { id: "a", channelName: "X" }, { id: "c" }]),
    ] as [ExportPayload, ExportPayload];
    const first = mergeImport(null, p0, at(0));
    const log0 = appendImportLogEntry(emptyImportLog(), p0, first, "tab");
    const second = mergeImport(first.library, p1, at(1));
    const log1 = appendImportLogEntry(log0, p1, second, "paste");

    expect(log1.entries[1]).toEqual({
      kind: "changes",
      importedAt: at(1),
      bookmarkletVersion: "1",
      pagePath: "/playlist?list=WL",
      scrapeMs: 1200,
      hiddenUnavailableCount: 0,
      via: "paste",
      summary: second.summary,
      added: [{ id: "new", title: "Title of new", position: 1, unavailable: true }],
      removed: ["b"],
      changed: [
        // no longer unavailable is logged as the flag false, as the bookmarklet read it, not as a cleared field
        { id: "a", set: { position: 2, unavailable: false }, cleared: [] },
        { id: "c", set: {}, cleared: ["channelName"] },
      ],
    });
  });

  it("does not change the log it is given", () => {
    const payload = payloadOf([{ id: "a" }]);
    const log = deepFreeze(appendImportLogEntry(emptyImportLog(), payload, mergeImport(null, payload, at(0)), "tab"));
    const next = payloadOf([{ id: "b" }, { id: "a" }]);
    const longer = appendImportLogEntry(log, next, mergeImport(libraryOf([storedVideo("a", { position: 1 })]), next, at(1)), "tab");
    expect(log.entries).toHaveLength(1);
    expect(longer.entries).toHaveLength(2);
  });
});

describe("rebuildLoggedList: the log loses nothing", () => {
  it("equals each payload's videos, for a run of imports that add, remove, bring back, rename, re-channel, clear a field and reorder", () => {
    const payloads = scriptedImports();
    const log = runImports(payloads);

    expect(log.entries).toHaveLength(payloads.length);
    expect(log.entries.map((entry) => entry.kind)).toEqual(["full", ...payloads.slice(1).map(() => "changes")]);
    expectLossFree(log, payloads);
  });

  it.each([1, 2, 3, 4, 5])("holds over a longer random run of imports (seed %i)", (seed) => {
    const payloads = randomImports(seed, 25);
    expectLossFree(runImports(payloads), payloads);
  });

  it.each([1, 2, 3, 4, 5])("holds for every entry that was saved when some log entries are lost (seed %i)", (seed) => {
    const payloads = randomImports(seed, 25);
    const random = seeded(seed + 100);
    const lostAt = payloads.map((_, i) => i).filter(() => random.chance(0.3));
    const log = runImports(payloads, [], lostAt);

    expect(lostAt.length).toBeGreaterThan(0);
    expect(log.entries.length).toBe(payloads.length - lostAt.length);
    expectLossFree(
      log,
      payloads.filter((_, i) => !lostAt.includes(i)),
    );
  });

  it("restarts from a full entry in the middle of the log (the list was forgotten)", () => {
    const payloads = scriptedImports();
    const log = runImports(payloads, [3]);

    expect(log.entries.map((entry) => entry.kind)).toEqual(["full", "changes", "changes", "full", "changes", "changes", "changes"]);
    expectLossFree(log, payloads);
  });

  it("does not change the log or the entries it rebuilds from", () => {
    const payloads = scriptedImports();
    const log = deepFreeze(runImports(payloads));
    expectLossFree(log, payloads);
  });

  it.each([-1, 7, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("throws a RangeError for index %s", (index) => {
    const log = runImports(scriptedImports());
    expect(() => rebuildLoggedList(log, index)).toThrow(RangeError);
  });

  it("throws a RangeError for any index of an empty log", () => {
    expect(() => rebuildLoggedList(emptyImportLog(), 0)).toThrow(RangeError);
  });

  it("rebuilds from an empty list when a hand-edited log does not begin with a full entry", () => {
    const log = runImports(scriptedImports());
    const cut = { ...log, entries: log.entries.slice(1, 3) };
    // the second entry added only f; the videos it merely changed were never in the list the log knows of
    expect(rebuildLoggedList(cut, 0).map((v) => v.id)).toEqual(["f"]);
  });
});

describe("loadImportLog, saveImportLog, clearImportLog", () => {
  const log = runImports(scriptedImports());

  it("gives back the same log that was saved, and says empty when nothing is stored", () => {
    const store = memoryStore();
    expect(loadImportLog(store)).toEqual({ status: "empty" });
    saveImportLog(store, log);
    expect(loadImportLog(store)).toEqual({ status: "ok", value: log });
  });

  it("keeps an empty log as a log", () => {
    const store = memoryStore();
    saveImportLog(store, emptyImportLog());
    expect(loadImportLog(store)).toEqual({ status: "ok", value: emptyImportLog() });
  });

  const wrong: [string, string][] = [
    ["text that is not JSON", "{no"],
    ["JSON of another shape", "[]"],
    ["entries that are not a list", JSON.stringify({ version: 1, entries: {} })],
    ["an entry of an unknown kind", JSON.stringify({ version: 1, entries: [{ kind: "other", importedAt: T0 }] })],
    ["a full entry without videos", JSON.stringify({ version: 1, entries: [{ kind: "full", importedAt: T0 }] })],
    ["a version of 0", JSON.stringify({ version: 0, entries: [] })],
  ];
  it.each(wrong)("is unreadable, with a reason, for %s, and leaves it in place", (_name, text) => {
    const store = memoryStore();
    store.setItem(IMPORT_LOG_STORAGE_KEY, text);
    const loaded = loadImportLog(store);
    expect(loaded.status).toBe("unreadable");
    expect(loaded.status === "unreadable" && loaded.reason.length > 10).toBe(true);
    expect(store.getItem(IMPORT_LOG_STORAGE_KEY)).toBe(text);
  });

  it("is unreadable, naming the newer version, for a version newer than this app's, and leaves it in place", () => {
    const text = JSON.stringify({ version: IMPORT_LOG_VERSION + 1, entries: [] });
    const store = memoryStore();
    store.setItem(IMPORT_LOG_STORAGE_KEY, text);
    expect(loadImportLog(store)).toMatchObject({ status: "unreadable", reason: expect.stringContaining("newer version") });
    expect(store.getItem(IMPORT_LOG_STORAGE_KEY)).toBe(text);
  });

  it("does not throw when the browser refuses to read, and lets the store's error through when it cannot write", () => {
    expect(loadImportLog(refusingStore)).toMatchObject({ status: "unreadable" });
    expect(() => saveImportLog(refusingStore, log)).toThrow("quota is full");
  });

  it("clears only the log's key", () => {
    const store = memoryStore();
    saveImportLog(store, log);
    store.setItem(LIBRARY_STORAGE_KEY, "the library");
    clearImportLog(store);
    expect(loadImportLog(store)).toEqual({ status: "empty" });
    expect(store.getItem(LIBRARY_STORAGE_KEY)).toBe("the library");
  });
});

describe("serialiseImportLog", () => {
  const log = runImports(scriptedImports());

  it("gives two-space JSON that parses back to the same log", () => {
    const { text } = serialiseImportLog(log, "2026-03-05T12:00:00.000Z");
    expect(JSON.parse(text)).toEqual(log);
    expect(text).toBe(JSON.stringify(log, null, 2));
    expect(text.split("\n")[1]).toMatch(/^ {2}"version"/);
  });

  it("names the file with the UTC date of now, even just after midnight UTC", () => {
    // 00:30 UTC on the 5th is still the 4th for anyone west of UTC
    expect(serialiseImportLog(log, "2026-03-05T00:30:00.000Z").fileName).toBe("watch-later-import-log-2026-03-05.json");
    expect(serialiseImportLog(log, "2026-03-04T23:59:59.999Z").fileName).toBe("watch-later-import-log-2026-03-04.json");
  });

  it("converts a timestamp with an offset to its UTC date", () => {
    expect(serialiseImportLog(log, "2026-03-05T01:30:00+02:00").fileName).toBe("watch-later-import-log-2026-03-04.json");
  });
});
