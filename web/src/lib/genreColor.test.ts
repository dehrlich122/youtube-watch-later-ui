import { GENRES } from "shared";
import { describe, expect, it } from "vitest";
import { genreColorVar } from "./genreColor";

describe("genreColorVar", () => {
  it("turns runs of other characters into one hyphen", () => {
    expect(genreColorVar("Science & Nature")).toBe("--genre-science-nature");
    expect(genreColorVar("How-to")).toBe("--genre-how-to");
    expect(genreColorVar("Music")).toBe("--genre-music");
  });
  it("gives a distinct name for every genre", () => {
    expect(new Set(GENRES.map(genreColorVar)).size).toBe(GENRES.length);
  });
});
