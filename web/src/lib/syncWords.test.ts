import { describe, expect, it } from "vitest";
import { libraryOf, storedVideo } from "./importTestBuilders";
import { enrichmentFailure, enrichmentProgress, labellingNotice, labellingProgressWords, listView, REASONS_SHOWN, refusalWords } from "./syncWords";

const LIST = libraryOf([storedVideo("aaaaaaaaaaa")]);

describe("listView", () => {
  it("is the sample when signed out, with or without a library", () => {
    expect(listView({ kind: "signed-out" }, null)).toEqual({ kind: "sample" });
    expect(listView({ kind: "signed-out" }, LIST)).toEqual({ kind: "sample" });
  });

  it("is loading while nothing is known", () => {
    expect(listView({ kind: "loading" }, null)).toEqual({ kind: "loading" });
    expect(listView({ kind: "loading" }, LIST)).toEqual({ kind: "loading" });
  });

  it("is the list when ready with one, and empty for an account that never imported", () => {
    expect(listView({ kind: "ready" }, LIST)).toEqual({ kind: "list" });
    expect(listView({ kind: "ready" }, null)).toEqual({ kind: "empty" });
  });

  it("keeps the copy with the message when unreachable, and shows only the message without one", () => {
    const load = { kind: "unreachable" as const, message: "Could not reach the server." };
    expect(listView(load, LIST)).toEqual({ kind: "list", unreachable: "Could not reach the server." });
    expect(listView(load, null)).toEqual({ kind: "unavailable", message: "Could not reach the server." });
  });
});

describe("enrichmentProgress and enrichmentFailure", () => {
  it("words a running loop with thousands separators", () => {
    expect(enrichmentProgress({ kind: "running", done: 1250, total: 3000 })).toBe("Getting details: 1,250 of 3,000");
    expect(enrichmentProgress({ kind: "running", done: 0, total: 40 })).toBe("Getting details: 0 of 40");
  });

  it("says nothing when idle or failed, and gives the failure's message only when failed", () => {
    expect(enrichmentProgress({ kind: "idle" })).toBeNull();
    expect(enrichmentProgress({ kind: "failed", message: "x", done: 1, total: 2 })).toBeNull();
    expect(enrichmentFailure({ kind: "failed", message: "Could not get details.", done: 1, total: 2 })).toBe("Could not get details.");
    expect(enrichmentFailure({ kind: "idle" })).toBeNull();
    expect(enrichmentFailure({ kind: "running", done: 1, total: 2 })).toBeNull();
  });
});

describe("refusalWords", () => {
  it("points at signing in when signed out", () => {
    expect(refusalWords({ ok: false, kind: "signed-out", reasons: ["You are signed out."] })).toEqual({ heading: "Sign in to import", reasons: [], more: 0, signIn: true });
  });

  it("words a list the Worker could not save", () => {
    expect(refusalWords({ ok: false, kind: "not-sent", reasons: ["Could not reach the server."] })).toEqual({
      heading: "Your list was not saved",
      reasons: ["Could not reach the server."],
      more: 0,
      signIn: false,
    });
  });

  it("words a list that could not be read, for invalid and not-json", () => {
    for (const kind of ["invalid", "not-json"] as const) {
      expect(refusalWords({ ok: false, kind, reasons: ["one"] })).toMatchObject({ heading: "That list could not be read", reasons: ["one"], more: 0 });
    }
  });

  it("lists the first few reasons and counts the rest", () => {
    const reasons = ["a", "b", "c", "d", "e"];
    const words = refusalWords({ ok: false, kind: "invalid", reasons });
    expect(words.reasons).toEqual(reasons.slice(0, REASONS_SHOWN));
    expect(words.more).toBe(reasons.length - REASONS_SHOWN);
  });
});

describe("labelling words", () => {
  it("counts the progress while running, and says nothing otherwise", () => {
    expect(labellingProgressWords({ kind: "running", done: 120, total: 3000 })).toBe("Labelling: 120 of 3,000");
    expect(labellingProgressWords({ kind: "idle" })).toBeNull();
    expect(labellingProgressWords({ kind: "paused" })).toBeNull();
    expect(labellingProgressWords({ kind: "daily-limit" })).toBeNull();
  });

  it("says why labelling paused, with a way to try again", () => {
    expect(labellingNotice({ kind: "paused" })).toEqual({
      text: "Labelling is paused because the labelling service is busy. It carries on the next time you open the app.",
      retry: true,
    });
  });

  it("says the daily limit is used up, with no way to try again", () => {
    expect(labellingNotice({ kind: "daily-limit" })).toEqual({
      text: "Today's labelling limit is used up. Labelling carries on tomorrow.",
      retry: false,
    });
  });

  it("shows the failure message, with a way to try again", () => {
    expect(labellingNotice({ kind: "failed", message: "Something went wrong." })).toEqual({ text: "Something went wrong.", retry: true });
  });

  it("has no notice while idle or running", () => {
    expect(labellingNotice({ kind: "idle" })).toBeNull();
    expect(labellingNotice({ kind: "running", done: 1, total: 2 })).toBeNull();
  });
});
