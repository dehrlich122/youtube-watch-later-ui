// Test-only: the steps the web unit tests share to reach the controls in the filters panel (behind the "Filters"
// button). Nothing in the app imports this file.
import { fireEvent, screen, within } from "@testing-library/react";

/** Open the filters panel, unless it already is, and return queries scoped to it. */
export function openFilters() {
  if (document.querySelector("dialog[open]") === null) fireEvent.click(screen.getByRole("button", { name: /^Filters/ }));
  return within(document.querySelector("dialog") as HTMLDialogElement);
}

export function closeFilters() {
  if (document.querySelector("dialog[open]") !== null) fireEvent.click(screen.getByRole("button", { name: "Close filters" }));
}

/** A control of the filters panel, found by its label, with the panel opened first. */
export function field(label: string) {
  openFilters();
  return screen.getByLabelText(label);
}

/** A chip of one row of the filters panel, with the panel opened first. */
export function chip(row: string, name: RegExp) {
  openFilters();
  return within(screen.getByRole("group", { name: row })).getByRole("button", { name });
}

export function headerTotals(): string {
  return document.querySelector(".header__totals")?.textContent ?? "";
}
