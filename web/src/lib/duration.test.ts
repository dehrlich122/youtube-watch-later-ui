import { describe, expect, it } from "vitest";
import { formatDuration } from "./duration";

describe("formatDuration", () => {
  it("formats under an hour as m:ss", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(65)).toBe("1:05");
  });

  it("formats an hour or more as h:mm:ss", () => {
    expect(formatDuration(3723)).toBe("1:02:03");
  });

  it("clamps negative and fractional input", () => {
    expect(formatDuration(-5)).toBe("0:00");
    expect(formatDuration(59.9)).toBe("0:59");
  });
});
