import { describe, expect, it } from "vitest";
import { GROUP_KEYS, groupVideos, MISSING_KEY, MISSING_LABELS, type PresentFields, presentFields, SORT_KEYS } from "./library";
import { storedVideo } from "./importTestBuilders";
import { availableGroups, availableSorts, defaultGroup, missingFieldsNote, resolveViewState } from "./listView";
import { DEFAULT_VIEW_STATE, type ViewState } from "./viewState";

const ALL: PresentFields = { genre: true, format: true, uploadedAt: true, channel: true };
const BARE: PresentFields = { genre: false, format: false, uploadedAt: false, channel: true };
const NOTHING: PresentFields = { genre: false, format: false, uploadedAt: false, channel: false };
const state = (over: Partial<ViewState>): ViewState => ({ ...DEFAULT_VIEW_STATE, ...over });

describe("defaultGroup", () => {
  it("is genre when some video has one, whatever else is there", () => {
    expect(defaultGroup(ALL)).toBe("genre");
    expect(defaultGroup({ ...NOTHING, genre: true })).toBe("genre");
  });

  it("is channel when no video has a genre but some has a channel", () => {
    expect(defaultGroup(BARE)).toBe("channel");
  });

  it("is none when no video has a genre or a channel", () => {
    expect(defaultGroup(NOTHING)).toBe("none");
  });
});

describe("availableGroups and availableSorts", () => {
  it("offer everything when every field is present", () => {
    expect(availableGroups(ALL)).toEqual([...GROUP_KEYS]);
    expect(availableSorts(ALL)).toEqual([...SORT_KEYS]);
  });

  it("leave out genre, format and the upload sorts when no video has them, keeping the rest in order", () => {
    expect(availableGroups(BARE)).toEqual(["none", "channel", "length"]);
    expect(availableSorts(BARE)).toEqual(["saved-newest", "saved-oldest", "shortest", "longest"]);
  });

  it("decide each field on its own", () => {
    expect(availableGroups({ ...BARE, genre: true })).toEqual(["none", "genre", "channel", "length"]);
    expect(availableGroups({ ...BARE, format: true })).toEqual(["none", "channel", "length", "format"]);
    expect(availableGroups({ ...ALL, channel: false })).not.toContain("channel");
    expect(availableSorts({ ...BARE, uploadedAt: true })).toEqual([...SORT_KEYS]);
  });

  it("always offer None and Length", () => {
    expect(availableGroups(NOTHING)).toEqual(["none", "length"]);
  });
});

describe("resolveViewState", () => {
  it("returns the state unchanged when the list has every field", () => {
    const chosen = state({ genres: ["Music & Relaxation"], formats: ["Essay"], group: "format", sort: "uploaded-oldest", search: "q" });
    expect(resolveViewState(chosen, ALL)).toEqual(chosen);
  });

  it("ignores a genre or format filter the list has no field for", () => {
    const resolved = resolveViewState(state({ genres: ["Music & Relaxation"], formats: ["Essay"], search: "q", lengths: ["5-20"] }), BARE);
    expect(resolved.genres).toEqual([]);
    expect(resolved.formats).toEqual([]);
    expect(resolved.search).toBe("q");
    expect(resolved.lengths).toEqual(["5-20"]);
  });

  it("keeps a genre filter when the list has genres, and ignores only the format one", () => {
    const resolved = resolveViewState(state({ genres: ["Music & Relaxation"], formats: ["Essay"] }), { ...BARE, genre: true });
    expect(resolved.genres).toEqual(["Music & Relaxation"]);
    expect(resolved.formats).toEqual([]);
  });

  it("turns grouping by genre or format into the default grouping", () => {
    expect(resolveViewState(state({ group: "genre" }), BARE).group).toBe("channel");
    expect(resolveViewState(state({ group: "format" }), BARE).group).toBe("channel");
    expect(resolveViewState(state({ group: "genre" }), NOTHING).group).toBe("none");
  });

  it("turns grouping by channel into the default grouping when no video has a channel", () => {
    expect(resolveViewState(state({ group: "channel" }), { ...NOTHING, genre: true }).group).toBe("genre");
  });

  it("lets None and Length be chosen on a list without genres", () => {
    expect(resolveViewState(state({ group: "none" }), BARE).group).toBe("none");
    expect(resolveViewState(state({ group: "length" }), BARE).group).toBe("length");
  });

  it("turns an upload-date sort into Newest saved", () => {
    expect(resolveViewState(state({ sort: "uploaded-newest" }), BARE).sort).toBe("saved-newest");
    expect(resolveViewState(state({ sort: "uploaded-oldest" }), BARE).sort).toBe("saved-newest");
    expect(resolveViewState(state({ sort: "longest" }), BARE).sort).toBe("longest");
  });

  it("does not change its input", () => {
    const chosen = Object.freeze(state({ genres: ["Music & Relaxation"], group: "genre", sort: "uploaded-newest" }));
    expect(() => resolveViewState(chosen, BARE)).not.toThrow();
    expect(chosen.genres).toEqual(["Music & Relaxation"]);
  });
});

describe("missingFieldsNote", () => {
  it("says genres and formats appear once labelled when neither is there", () => {
    expect(missingFieldsNote(BARE)).toBe("Genres and formats appear here once your videos are labelled.");
  });

  it("names only the one that is missing", () => {
    expect(missingFieldsNote({ ...BARE, format: true })).toBe("Genres appear here once your videos are labelled.");
    expect(missingFieldsNote({ ...BARE, genre: true })).toBe("Formats appear here once your videos are labelled.");
  });

  it("is null when both are there", () => {
    expect(missingFieldsNote(ALL)).toBeNull();
  });
});

describe("a list that is only part labelled", () => {
  const videos = [
    storedVideo("aaaaaaaaaaa", { genre: "Music & Relaxation", format: "Tutorial" }),
    storedVideo("bbbbbbbbbbb", { genre: "Music & Relaxation", format: "Lecture & Talk" }),
    storedVideo("ccccccccccc"),
  ];

  it("offers the genre and format controls and groups by genre", () => {
    const present = presentFields(videos);
    expect(missingFieldsNote(present)).toBeNull();
    expect(availableGroups(present)).toContain("genre");
    expect(availableGroups(present)).toContain("format");
    expect(resolveViewState(state({ group: "genre", genres: ["Music & Relaxation"] }), present)).toMatchObject({ group: "genre", genres: ["Music & Relaxation"] });
  });

  it("still lists the unlabelled videos, in a last section called \"No genre yet\"", () => {
    const groups = groupVideos(videos, "genre");
    expect(groups.map((group) => group.key)).toEqual(["Music & Relaxation", MISSING_KEY]);
    expect(groups[1].label).toBe(MISSING_LABELS.genre);
    expect(groups[1].videos.map((video) => video.id)).toEqual(["ccccccccccc"]);
  });
});
