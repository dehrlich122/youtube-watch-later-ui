import { describe, expect, it } from "vitest";
import { storedVideo } from "./importTestBuilders";
import { hiddenLabels, hiddenPatch, markFailure, markMessage, undoPatch, watchedLabels, watchedPatch } from "./markWords";

describe("markWords", () => {
  it("sends the opposite of the video's state", () => {
    expect(watchedPatch(storedVideo("aaaaaaaaaaa", {}))).toEqual({ watched: true });
    expect(watchedPatch(storedVideo("aaaaaaaaaaa", { watched: true }))).toEqual({ watched: false });
    expect(hiddenPatch(storedVideo("aaaaaaaaaaa", {}))).toEqual({ hidden: true });
    expect(hiddenPatch(storedVideo("aaaaaaaaaaa", { hidden: true }))).toEqual({ hidden: false });
  });

  it("undoes a patch with the same field the other way", () => {
    expect(undoPatch({ watched: true })).toEqual({ watched: false });
    expect(undoPatch({ watched: false })).toEqual({ watched: true });
    expect(undoPatch({ hidden: true })).toEqual({ hidden: false });
    expect(undoPatch({ hidden: false })).toEqual({ hidden: true });
  });

  it("words each mark and a refusal", () => {
    expect(markMessage({ watched: true }, "T")).toBe("Marked watched: T.");
    expect(markMessage({ hidden: true }, "T")).toBe("Hidden: T.");
    expect(markMessage({ watched: false }, "T")).toBe("Marked not watched: T.");
    expect(markMessage({ hidden: false }, "T")).toBe("Shown again: T.");
    expect(markFailure("No.")).toBe("That change was not saved. No.");
  });

  it("labels the buttons by the video's state and names the video", () => {
    const video = storedVideo("aaaaaaaaaaa", { title: "Talk" });
    expect(watchedLabels(video)).toEqual({ text: "Watched", name: "Mark watched: Talk" });
    expect(watchedLabels({ ...video, watched: true })).toEqual({ text: "Not watched", name: "Mark not watched: Talk" });
    expect(hiddenLabels(video)).toEqual({ text: "Hide", name: "Hide: Talk" });
    expect(hiddenLabels({ ...video, hidden: true })).toEqual({ text: "Unhide", name: "Unhide: Talk" });
  });
});
