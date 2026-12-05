import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LabellingLine } from "./SyncLines";

const line = (container: HTMLElement) => container.querySelector(".sync-line") as HTMLElement;

describe("LabellingLine", () => {
  it("is an empty polite live region when idle", () => {
    const { container } = render(<LabellingLine labelling={{ kind: "idle" }} onRetry={() => undefined} />);
    expect(line(container).getAttribute("aria-live")).toBe("polite");
    expect(line(container).textContent).toBe("");
  });

  it("shows the progress with no button while running", () => {
    const { container } = render(<LabellingLine labelling={{ kind: "running", done: 120, total: 3000 }} onRetry={() => undefined} />);
    expect(line(container).textContent).toBe("Labelling: 120 of 3,000");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it.each([
    ["paused", { kind: "paused" } as const],
    ["failed", { kind: "failed", message: "Labelling failed." } as const],
  ])("offers 'Try again' when %s, and it calls onRetry", (_name, labelling) => {
    const onRetry = vi.fn();
    render(<LabellingLine labelling={labelling} onRetry={onRetry} />);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("has no button and no error styling at the daily limit", () => {
    const { container } = render(<LabellingLine labelling={{ kind: "daily-limit" }} onRetry={() => undefined} />);
    expect(line(container).textContent).toBe("Today's labelling limit is used up. Labelling carries on tomorrow.");
    expect(screen.queryByRole("button")).toBeNull();
    expect(container.querySelector("[class*=error]")).toBeNull();
    expect(container.querySelector("[role=alert]")).toBeNull();
  });
});
