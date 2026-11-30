import type { Video } from "shared";
import { describe, expect, it } from "vitest";
import { mergeImport } from "./import";
import { deepFreeze, libraryOf, payloadOf, storedVideo, T0, T1, T2 } from "./importTestBuilders";

describe("mergeImport: a first import", () => {
  it("adds everything with firstSeenAt = importedAt, unwatched and visible, when nothing is stored", () => {
    const payload = payloadOf([
      { id: "a", channelName: "Chan", channelId: "UC1", lengthSeconds: 600 },
      { id: "b", unavailable: true },
    ]);
    const result = mergeImport(null, payload, T1);

    expect(result.first).toBe(true);
    expect(result.importedAt).toBe(T1);
    expect(result.library.videos).toEqual([
      {
        id: "a",
        title: "Title of a",
        channelName: "Chan",
        channelId: "UC1",
        lengthSeconds: 600,
        position: 1,
        firstSeenAt: T1,
        watched: false,
        hidden: false,
      },
      { id: "b", title: "Title of b", position: 2, unavailable: true, firstSeenAt: T1, watched: false, hidden: false },
    ]);
    expect(result.library.archive).toEqual([]);
    expect(result.added).toEqual(result.library.videos);
    expect(result.removed).toEqual([]);
    expect(result.changed).toEqual([]);
    expect(result.summary).toEqual({ found: 2, added: 2, removed: 0, updated: 0, unavailable: 1 });
  });

  it("sets unavailable only when true and leaves absent fields absent", () => {
    const [video] = mergeImport(null, payloadOf([{ id: "a" }]), T1).library.videos;
    expect(video).not.toHaveProperty("unavailable");
    expect(video).not.toHaveProperty("channelName");
    expect(video).not.toHaveProperty("channelId");
    expect(video).not.toHaveProperty("lengthSeconds");
  });

  it("is not a first import when a stored library exists, even an empty one", () => {
    expect(mergeImport(libraryOf([]), payloadOf([{ id: "a" }]), T1).first).toBe(false);
  });
});

describe("mergeImport: a video new to the list", () => {
  it("is added with firstSeenAt = importedAt and listed in added, in list order", () => {
    const stored = libraryOf([storedVideo("a", { position: 1 })]);
    const result = mergeImport(stored, payloadOf([{ id: "n1" }, { id: "a" }, { id: "n2" }]), T1);

    expect(result.library.videos.map((v) => v.id)).toEqual(["n1", "a", "n2"]);
    expect(result.added.map((v) => [v.id, v.firstSeenAt])).toEqual([
      ["n1", T1],
      ["n2", T1],
    ]);
    expect(result.summary.added).toBe(2);
    expect(result.first).toBe(false);
  });
});

describe("mergeImport: a video already on the list", () => {
  const classified: Partial<Video> = {
    uploadedAt: "2025-05-05T10:00:00.000Z",
    genre: "History",
    subTopics: ["rome"],
    format: "Essay",
    energy: "Deep",
    summary: "Invented summary.",
    viewCount: 1234,
  };

  it("keeps firstSeenAt, watched, hidden and the classified fields", () => {
    const stored = libraryOf([
      storedVideo("a", { ...classified, firstSeenAt: "2025-12-01T00:00:00.000Z", watched: true, hidden: true, position: 1 }),
    ]);
    const result = mergeImport(stored, payloadOf([{ id: "a", title: "A new title" }]), T1);

    expect(result.library.videos).toEqual([
      {
        ...classified,
        id: "a",
        title: "A new title",
        position: 1,
        firstSeenAt: "2025-12-01T00:00:00.000Z",
        watched: true,
        hidden: true,
      },
    ]);
    expect(result.added).toEqual([]);
  });

  it("takes the payload's fields and removes a field the payload lacks", () => {
    const stored = libraryOf([
      storedVideo("a", { channelName: "Old", channelId: "UC1", lengthSeconds: 300, unavailable: true, position: 4 }),
    ]);
    const result = mergeImport(stored, payloadOf([{ id: "a", channelName: "New", lengthSeconds: 450 }]), T1);

    const video = result.library.videos[0];
    expect(video).toEqual({
      id: "a",
      title: "Title of a",
      channelName: "New",
      lengthSeconds: 450,
      position: 1,
      firstSeenAt: T0,
      watched: false,
      hidden: false,
    });
    expect(video).not.toHaveProperty("channelId");
    expect(video).not.toHaveProperty("unavailable");
  });
});

describe("mergeImport: a video that left Watch Later", () => {
  it("moves to the archive unchanged, after the old archive, and is listed in removed in old list order", () => {
    const old = storedVideo("old", { firstSeenAt: "2025-01-01T00:00:00.000Z" });
    const gone1 = storedVideo("gone1", { genre: "Music", watched: true, position: 1 });
    const gone2 = storedVideo("gone2", { position: 3 });
    const stored = libraryOf([gone1, storedVideo("stay", { position: 2 }), gone2], { archive: [old] });
    const result = mergeImport(stored, payloadOf([{ id: "stay" }]), T1);

    expect(result.library.videos.map((v) => v.id)).toEqual(["stay"]);
    expect(result.library.archive).toEqual([old, gone1, gone2]);
    expect(result.removed).toEqual([gone1, gone2]);
    expect(result.summary.removed).toBe(2);
  });
});

describe("mergeImport: a video back from the archive", () => {
  it("leaves the archive, keeps its original firstSeenAt, watched, hidden and classification, and counts as added", () => {
    const back = storedVideo("back", {
      firstSeenAt: "2025-03-03T00:00:00.000Z",
      watched: true,
      hidden: true,
      genre: "Gaming",
      channelName: "Old name",
      position: 9,
    });
    const other = storedVideo("other");
    const stored = libraryOf([storedVideo("a", { position: 1 })], { archive: [other, back] });
    const result = mergeImport(stored, payloadOf([{ id: "a" }, { id: "back", channelName: "New name" }]), T1);

    expect(result.library.videos[1]).toEqual({
      id: "back",
      title: "Title of back",
      channelName: "New name",
      position: 2,
      firstSeenAt: "2025-03-03T00:00:00.000Z",
      watched: true,
      hidden: true,
      genre: "Gaming",
    });
    expect(result.library.archive).toEqual([other]);
    expect(result.added.map((v) => v.id)).toEqual(["back"]);
    expect(result.summary).toMatchObject({ added: 1, updated: 0 });
    expect(result.changed).toEqual([]);
  });
});

describe("mergeImport: order, dates and the inputs", () => {
  it("lists videos in payload order and stamps updatedAt and lastImportedAt with importedAt", () => {
    const stored = libraryOf([storedVideo("a"), storedVideo("b"), storedVideo("c")]);
    const result = mergeImport(stored, payloadOf([{ id: "c" }, { id: "a" }, { id: "b" }]), T2);

    expect(result.library.videos.map((v) => [v.id, v.position])).toEqual([
      ["c", 1],
      ["a", 2],
      ["b", 3],
    ]);
    expect(result.library.updatedAt).toBe(T2);
    expect(result.library.lastImportedAt).toBe(T2);
    expect(result.importedAt).toBe(T2);
  });

  it("changes neither the stored library nor the payload", () => {
    const stored = deepFreeze(
      libraryOf([storedVideo("a", { channelName: "X", subTopics: ["t"] }), storedVideo("gone")], {
        archive: [storedVideo("back")],
      }),
    );
    const payload = deepFreeze(payloadOf([{ id: "a", title: "Renamed" }, { id: "back" }, { id: "new" }]));
    const before = JSON.stringify([stored, payload]);

    const result = mergeImport(stored, payload, T1);

    expect(JSON.stringify([stored, payload])).toBe(before);
    expect(result.library).not.toBe(stored);
  });
});

describe("mergeImport: the summary", () => {
  it("counts a title, channel, length or unavailable change as updated, but not a change of position alone", () => {
    const stored = libraryOf([
      storedVideo("title", { position: 1 }),
      storedVideo("chan", { position: 2, channelName: "X" }),
      storedVideo("id", { position: 3, channelId: "UC1" }),
      storedVideo("len", { position: 4, lengthSeconds: 60 }),
      storedVideo("flag", { position: 5 }),
      storedVideo("moved", { position: 6 }),
      storedVideo("same", { position: 7 }),
    ]);
    const payload = payloadOf([
      { id: "title", title: "Different" },
      { id: "chan", channelName: "Y" },
      { id: "id", channelId: "UC2" },
      { id: "len", lengthSeconds: 61 },
      { id: "flag", unavailable: true },
      { id: "same" },
      { id: "moved" },
    ]);
    const result = mergeImport(stored, payload, T1);

    expect(result.summary.updated).toBe(5);
    expect(result.changed.map((c) => c.id)).toEqual(["title", "chan", "id", "len", "flag", "same", "moved"]);
    expect(result.summary).toEqual({ found: 7, added: 0, removed: 0, updated: 5, unavailable: 1 });
  });

  it("does not count videos whose only change is their position, though changed lists them", () => {
    const stored = libraryOf([storedVideo("gone", { position: 1 }), storedVideo("a", { position: 2 })]);
    const result = mergeImport(stored, payloadOf([{ id: "a" }]), T1);

    expect(result.summary).toMatchObject({ removed: 1, updated: 0 });
    expect(result.changed).toEqual([{ id: "a", set: { position: 1 }, cleared: [] }]);
  });

  it("adds the hidden unavailable count to the unavailable rows", () => {
    const payload = payloadOf([{ id: "a", unavailable: true }, { id: "b" }, { id: "c", unavailable: true }], {
      hiddenUnavailableCount: 4,
    });
    expect(mergeImport(null, payload, T1).summary).toMatchObject({ found: 3, unavailable: 6 });
    expect(mergeImport(null, payloadOf([{ id: "a" }]), T1).summary.unavailable).toBe(0);
  });
});

describe("mergeImport: changed", () => {
  it("puts a field that went in cleared, not set to undefined, and a new value in set", () => {
    const stored = libraryOf([
      storedVideo("a", { position: 1, channelName: "X", channelId: "UC1", lengthSeconds: 90, unavailable: true }),
    ]);
    const result = mergeImport(stored, payloadOf([{ id: "a", title: "Renamed", lengthSeconds: 120 }]), T1);

    const [change] = result.changed;
    expect(change?.id).toBe("a");
    expect(change?.set).toEqual({ title: "Renamed", lengthSeconds: 120 });
    expect(change?.set).not.toHaveProperty("channelName");
    expect([...(change?.cleared ?? [])].sort()).toEqual(["channelId", "channelName", "unavailable"]);
  });

  it("puts a field that appeared in set, including the first position of a video that had none, and nothing for no change", () => {
    const stored = libraryOf([storedVideo("a"), storedVideo("b", { position: 2, unavailable: false })]);
    const result = mergeImport(stored, payloadOf([{ id: "x" }, { id: "b", channelName: "Now there" }]), T1);

    expect(result.changed).toEqual([{ id: "b", set: { channelName: "Now there" }, cleared: [] }]);
    const sampleLike = mergeImport(stored, payloadOf([{ id: "a" }]), T1);
    expect(sampleLike.changed).toEqual([{ id: "a", set: { position: 1 }, cleared: [] }]);
  });

  it("reads an absent unavailable flag and false as the same", () => {
    const stored = libraryOf([storedVideo("a", { position: 1, unavailable: false })]);
    expect(mergeImport(stored, payloadOf([{ id: "a" }]), T1).changed).toEqual([]);
  });
});
