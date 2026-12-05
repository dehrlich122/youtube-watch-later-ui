import { describe, expect, it } from "vitest";
import { thumbnailUrl, watchUrl } from "./videoLinks";

describe("videoLinks", () => {
  it("builds the watch page address", () => {
    expect(watchUrl("dQw4w9WgXcQ")).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  });

  it("builds the public thumbnail address", () => {
    expect(thumbnailUrl("dQw4w9WgXcQ")).toBe("https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg");
  });

  it("keeps an id with unusual characters inside its place in the address", () => {
    expect(watchUrl("a&b=c")).toBe("https://www.youtube.com/watch?v=a%26b%3Dc");
    expect(thumbnailUrl("a/b")).toBe("https://i.ytimg.com/vi/a%2Fb/mqdefault.jpg");
  });
});
