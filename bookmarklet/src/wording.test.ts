import { describe, expect, it } from "vitest";
import { doneText, progressText, refusedText, sentText } from "./wording";

describe("wording", () => {
  it("shows progress with thousands separators", () => {
    expect(progressText({ loaded: 300, total: 1204 })).toBe("Loading your list: 300 of 1,204");
  });

  it("shows only the rows so far when the total is unknown or lower than the rows", () => {
    expect(progressText({ loaded: 300 })).toBe("Loading your list: 300 so far");
    expect(progressText({ loaded: 300, total: 250 })).toBe("Loading your list: 300 so far");
  });

  it("says how many were sent and how many were left out", () => {
    expect(sentText(1, 0)).toBe("Sent 1 video. Waiting for the app to confirm.");
    expect(doneText(1204, 2)).toContain("1,204 videos sent");
    expect(doneText(1204, 2)).toContain("2 could not be read");
    expect(doneText(5, 0)).not.toContain("could not be read");
  });

  it("gives the app's reasons, a few of them", () => {
    expect(refusedText([])).toBe("The app did not accept the list.");
    expect(refusedText(["a", "b"])).toBe("The app did not accept the list: a; b.");
    expect(refusedText(["a", "b", "c", "d", "e"])).toBe("The app did not accept the list: a; b; c; and 2 more.");
  });
});
