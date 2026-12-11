// Runs before every component test (`*.test.tsx`, see vitest.config.ts). Testing Library only unmounts
// between tests by itself when Vitest globals are on, and this repo imports `afterEach` explicitly instead.
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(cleanup);

// jsdom (31) has no `showModal()` or `close()` on a `<dialog>`. These stand-ins do what the tests need of them: the
// `open` attribute, and the `close` event. Focus handling, Esc and the backdrop are checked in a real browser.
if (typeof HTMLDialogElement.prototype.showModal !== "function") {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
}
if (typeof HTMLDialogElement.prototype.close !== "function") {
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    if (!this.hasAttribute("open")) return;
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
}
