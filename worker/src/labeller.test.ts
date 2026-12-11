// The standing instruction (`LABELLING_INSTRUCTION`) against the genre list (`GENRES`) it talks about.
import { GENRES } from "shared";
import { describe, expect, it } from "vitest";
import { LABELLING_INSTRUCTION } from "./labeller";

/** Every genre the instruction names, as it writes them (the guidance lines for QA-006's list). */
const NAMED_GENRES = [
  "German Learning",
  "Daily Life & Vlogs",
  "Travel & Places",
  "Cities & Urban Planning",
  "Productivity & Planning",
  "Tech & Apps",
  "Philosophy",
  "Mindset & Manifestation",
  "Psychology & Mental Health",
  "Painting & Drawing",
  "Art, Books & Culture",
  "Math & Data",
  "Money & Finance",
  "Music & Relaxation",
  "Kids",
];

describe("LABELLING_INSTRUCTION", () => {
  it("guides German Learning, Cities & Urban Planning and Stoicism, and says a video's language never decides its genre", () => {
    expect(LABELLING_INSTRUCTION).toContain("German Learning: only videos that teach the German language");
    expect(LABELLING_INSTRUCTION).toContain("A video merely in German goes by its subject");
    expect(LABELLING_INSTRUCTION).toContain("Cities & Urban Planning: urbanism, public transport, housing");
    expect(LABELLING_INSTRUCTION).toContain("Philosophy includes Stoicism");
    expect(LABELLING_INSTRUCTION).toContain("The language of a video never decides its genre.");
  });

  it("sends tutorials for productivity apps to Productivity & Planning, not Tech & Apps", () => {
    expect(LABELLING_INSTRUCTION).toContain("tutorials for productivity apps (those do not go to Tech & Apps)");
  });

  it("names only genres that are on the list, each of them present in the text", () => {
    for (const name of NAMED_GENRES) {
      expect(GENRES as readonly string[]).toContain(name);
      expect(LABELLING_INSTRUCTION).toContain(name);
    }
  });

  it("keeps each guidance line short, since every call carries it", () => {
    for (const line of LABELLING_INSTRUCTION.split("\n")) expect(line.length).toBeLessThan(200);
  });
});
