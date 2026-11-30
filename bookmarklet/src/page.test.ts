import { describe, expect, it } from "vitest";
import { isWatchLaterPage, WATCH_LATER_PAGE_PATH } from "./page";

describe("isWatchLaterPage", () => {
  it("accepts the Watch Later address, with or without other query parts", () => {
    expect(isWatchLaterPage("https://www.youtube.com/playlist?list=WL")).toBe(true);
    expect(isWatchLaterPage("https://www.youtube.com/playlist?list=WL&index=3&pp=abc")).toBe(true);
    expect(isWatchLaterPage("https://www.youtube.com/playlist?list=WL#top")).toBe(true);
    expect(WATCH_LATER_PAGE_PATH).toBe("/playlist?list=WL");
  });

  it("refuses every other page", () => {
    expect(isWatchLaterPage("https://www.youtube.com/")).toBe(false);
    expect(isWatchLaterPage("https://www.youtube.com/playlist?list=PLabc")).toBe(false);
    expect(isWatchLaterPage("https://www.youtube.com/playlist")).toBe(false);
    expect(isWatchLaterPage("https://www.youtube.com/watch?v=fxtAAAAAA01&list=WL")).toBe(false);
    expect(isWatchLaterPage("https://music.youtube.com/playlist?list=WL")).toBe(false);
    expect(isWatchLaterPage("https://youtube.com/playlist?list=WL")).toBe(false);
    expect(isWatchLaterPage("http://www.youtube.com/playlist?list=WL")).toBe(false);
    expect(isWatchLaterPage("https://example.com/playlist?list=WL")).toBe(false);
    expect(isWatchLaterPage("about:blank")).toBe(false);
    expect(isWatchLaterPage("not a url")).toBe(false);
  });
});
