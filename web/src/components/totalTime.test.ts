import { describe, expect, it } from "vitest";
import { formatCountAndTime, formatTotalTime } from "./totalTime";

describe("formatTotalTime", () => {
  it("shows hours and minutes", () => {
    expect(formatTotalTime(61 * 3600 + 20 * 60)).toBe("61 h 20 m");
  });
  it("leaves out hours under an hour", () => {
    expect(formatTotalTime(45 * 60)).toBe("45 m");
    expect(formatTotalTime(0)).toBe("0 m");
  });
  it("rounds to the nearest minute", () => {
    expect(formatTotalTime(89)).toBe("1 m");
    expect(formatTotalTime(91)).toBe("2 m");
  });
});

describe("formatCountAndTime", () => {
  it("joins count and time, with a singular for one", () => {
    expect(formatCountAndTime(120, 3600)).toBe("120 videos · 1 h 0 m");
    expect(formatCountAndTime(1, 600)).toBe("1 video · 10 m");
  });
});
