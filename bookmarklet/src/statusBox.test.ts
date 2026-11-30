import { describe, expect, it, vi } from "vitest";
import { loadFixture } from "../fixtures/loadFixture";
import { createStatusBox } from "./statusBox";

function boxes(document: Document) {
  return document.querySelectorAll("#wlo-bookmarklet-status");
}

describe("createStatusBox", () => {
  it("puts one fixed box on the page with its text as plain text, not markup", () => {
    const document = loadFixture();
    const box = createStatusBox(document, () => {});
    box.setText("Tom & <b>Jerry</b>", "error");
    const element = document.querySelector("#wlo-bookmarklet-status") as HTMLElement;
    expect(boxes(document)).toHaveLength(1);
    expect(element.style.position).toBe("fixed");
    expect(element.textContent).toContain("Tom & <b>Jerry</b>");
    expect(element.querySelector("b")).toBeNull();
    expect(element.getAttribute("style")).not.toBeNull();
  });

  it("replaces a box left behind rather than stacking a second one", () => {
    const document = loadFixture();
    createStatusBox(document, () => {});
    createStatusBox(document, () => {});
    expect(boxes(document)).toHaveLength(1);
  });

  it("has a close control that calls onClose, and remove takes the box away", () => {
    const document = loadFixture();
    const onClose = vi.fn();
    const box = createStatusBox(document, onClose);
    (document.querySelector('#wlo-bookmarklet-status button[aria-label="Close the Watch Later import box"]') as HTMLElement).click();
    expect(onClose).toHaveBeenCalledTimes(1);
    box.remove();
    expect(boxes(document)).toHaveLength(0);
  });

  it("shows an action button with a label, runs its handler on click, and hides it again", () => {
    const document = loadFixture();
    const box = createStatusBox(document, () => {});
    const buttons = () => Array.from(document.querySelectorAll("#wlo-bookmarklet-status button")) as HTMLElement[];
    const action = buttons().find((b) => b.getAttribute("aria-label") === null) as HTMLElement;
    expect(action.style.display).toBe("none");
    const onClick = vi.fn();
    box.setAction("Copy the list", onClick);
    expect(action.style.display).not.toBe("none");
    expect(action.textContent).toBe("Copy the list");
    action.click();
    expect(onClick).toHaveBeenCalledTimes(1);
    box.setAction(null);
    expect(action.style.display).toBe("none");
    action.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("Ra3: the action button takes focus when it appears, and the close control says which box it closes", () => {
    const document = loadFixture();
    const box = createStatusBox(document, () => {});
    const buttons = () => Array.from(document.querySelectorAll("#wlo-bookmarklet-status button")) as HTMLElement[];
    const action = buttons().find((b) => b.getAttribute("aria-label") === null) as HTMLElement;
    const close = buttons().find((b) => b.getAttribute("aria-label") !== null) as HTMLElement;
    expect(close.getAttribute("aria-label")).toBe("Close the Watch Later import box");
    expect(document.activeElement).not.toBe(action);
    box.setAction("Copy the list", () => {});
    expect(document.activeElement).toBe(action);
  });
});
