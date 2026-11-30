import { describe, expect, it, vi } from "vitest";
import { copyText } from "./clipboard";
import { fakeTab, hostWindow } from "./testHost";

function withClipboard(writeText: (text: string) => Promise<void>) {
  const { win } = hostWindow({ tab: fakeTab() });
  Object.defineProperty(win.navigator, "clipboard", { value: { writeText }, configurable: true });
  return win;
}

describe("copyText", () => {
  it("writes the text to the clipboard", async () => {
    const writeText = vi.fn(async () => {});
    expect(await copyText(withClipboard(writeText), "hello")).toBe(true);
    expect(writeText).toHaveBeenCalledWith("hello");
  });

  it("returns false when the browser refuses", async () => {
    expect(await copyText(withClipboard(() => Promise.reject(new Error("denied"))), "hello")).toBe(false);
  });

  it("returns false when there is no clipboard at all", async () => {
    const { win } = hostWindow({ tab: fakeTab() });
    expect(await copyText(win, "hello")).toBe(false);
  });
});
