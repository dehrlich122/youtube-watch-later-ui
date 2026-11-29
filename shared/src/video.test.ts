import { describe, expect, it } from "vitest";
import { ENERGY_LEVELS, FORMATS, GENRES } from "./video";

describe("the fixed lists", () => {
  it("has the twenty genres of the M1 spec, Other last", () => {
    expect(GENRES).toHaveLength(20);
    expect(GENRES.at(-1)).toBe("Other");
  });

  it("has no duplicates in any list", () => {
    for (const list of [GENRES, FORMATS, ENERGY_LEVELS]) {
      expect(new Set(list).size).toBe(list.length);
    }
  });

  it("has three energy levels, lightest first", () => {
    expect(ENERGY_LEVELS).toEqual(["Light", "Medium", "Deep"]);
  });
});
