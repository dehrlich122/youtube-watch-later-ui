import { describe, expect, it } from "vitest";
import { copyOfferText, doneText, NOT_CONFIRMED, progressText, refusedText, sentText, STOPPED } from "./wording";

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

  it("Ra1: says the app did not confirm, and what to do instead", () => {
    const text = copyOfferText(NOT_CONFIRMED, 1204, "https://app.example.test/#import");
    expect(text).toContain("did not confirm");
    expect(text).toContain("1,204 videos");
    expect(text).toContain("https://app.example.test/#import");
  });

  it("Ra2: tells the app tab that nothing was imported when the box is closed", () => {
    expect(STOPPED).toBe("Stopped on the YouTube tab. Nothing was imported.");
  });
});
