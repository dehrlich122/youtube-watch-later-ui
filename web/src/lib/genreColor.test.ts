import { GENRES } from "shared";
import { describe, expect, it } from "vitest";
import { genreColorVar } from "./genreColor";

describe("genreColorVar", () => {
  it("turns runs of other characters into one hyphen", () => {
    expect(genreColorVar("Art, Books & Culture")).toBe("--genre-art-books-culture");
    expect(genreColorVar("Film & TV")).toBe("--genre-film-tv");
    expect(genreColorVar("Tech & Apps")).toBe("--genre-tech-apps");
  });
  it("gives a distinct name for every genre", () => {
    expect(new Set(GENRES.map(genreColorVar)).size).toBe(GENRES.length);
  });
});
