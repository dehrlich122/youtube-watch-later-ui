import { describe, expect, it } from "vitest";
import { parseClockDuration } from "./clock";

describe("parseClockDuration", () => {
  it("parses m:ss and h:mm:ss", () => {
    expect(parseClockDuration("4:05")).toBe(245);
    expect(parseClockDuration(" 1:02:03 ")).toBe(3723);
  });

  it("returns null for non-length badges", () => {
    expect(parseClockDuration("LIVE")).toBeNull();
    expect(parseClockDuration("")).toBeNull();
    expect(parseClockDuration("4:5")).toBeNull();
  });
});
