// The filters panel (M5-2): closed, the page has a search box and one button; the button opens a modal <dialog>
// holding every control. jsdom has only a stand-in for showModal() and close() (web/src/testSetup.ts), so the real
// focus trap, Esc and backdrop are checked in a browser by the end-to-end suite.
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "./App";
import { storedVideo } from "./lib/importTestBuilders";

beforeEach(() => window.history.replaceState(null, "", "/"));

const filtersButton = () => screen.getByRole("button", { name: /^Filters/ });
const dialogElement = () => document.querySelector("dialog") as HTMLDialogElement;
const openPanel = () => {
  fireEvent.click(filtersButton());
  return within(dialogElement());
};
const headerTotals = () => document.querySelector(".header__totals")?.textContent ?? "";
const chipIn = (panel: ReturnType<typeof within>, row: string, name: RegExp) =>
  within(panel.getByRole("group", { name: row })).getByRole("button", { name });
const lastButton = () => within(dialogElement()).getByRole("button", { name: /^Show \d+ videos?$/ });
const activeChips = () => document.querySelectorAll(".active-filters .chip--tag").length;

const ONE = [storedVideo("aaaaaaaaaaa", { title: "Lone talk", lengthSeconds: 600 })];
const UNLABELLED = [...ONE, storedVideo("bbbbbbbbbbb", { title: "Second talk", lengthSeconds: 900 })];

describe("the page with the panel closed", () => {
  it("has a search box and a Filters button on one row, and none of the filter controls", () => {
    render(<App />);
    const row = document.querySelector(".toolbar") as HTMLElement;
    expect(within(row).getByRole("searchbox")).toBeTruthy();
    expect(within(row).getByRole("button", { name: "Filters" })).toBeTruthy();
    for (const group of ["Genre", "Length"]) expect(screen.queryByRole("group", { name: group })).toBeNull();
    for (const label of ["Format", "Group by", "Sort", "Show watched", "Show hidden"]) expect(screen.queryByLabelText(label)).toBeNull();
    expect(filtersButton().getAttribute("aria-expanded")).toBe("false");
    expect(filtersButton().getAttribute("aria-haspopup")).toBe("dialog");
  });
});

describe("opening the panel", () => {
  it("holds every control, in order, under the heading Filters, and the button says it is expanded", () => {
    render(<App />);
    const panel = openPanel();
    expect(filtersButton().getAttribute("aria-expanded")).toBe("true");
    expect(dialogElement().hasAttribute("open")).toBe(true);
    expect(screen.getByRole("dialog", { name: "Filters" })).toBe(dialogElement());
    expect(panel.getByRole("heading", { level: 2, name: "Filters" })).toBeTruthy();
    const order = [...dialogElement().querySelectorAll(".chip-row__label, .field__label, .check, h3")].map((el) => el.textContent?.trim());
    expect(order).toEqual(["Genre", "Length", "Format", "Show watched", "Show hidden", "View", "Group by", "Sort"]);
  });

  it("applies a choice at once: the address bar, the totals and the last button follow, and the panel stays open", () => {
    render(<App />);
    const panel = openPanel();
    const before = lastButton().textContent;
    fireEvent.click(chipIn(panel, "Genre", /^Tech & Apps/));
    expect(window.location.search).toBe("?genre=Tech+%26+Apps");
    expect(dialogElement().hasAttribute("open")).toBe(true);
    const count = Number.parseInt(headerTotals(), 10);
    expect(lastButton().textContent).toBe(`Show ${count} videos`);
    expect(lastButton().textContent).not.toBe(before);
  });

  it("says Show 1 video, and Show 0 videos", () => {
    render(<App videos={ONE} imported />);
    const panel = openPanel();
    expect(panel.getByRole("button", { name: "Show 1 video" })).toBeTruthy();
    expect(panel.getByRole("status").textContent).toBe("1 video");
    // Behind a modal dialog the search box is inert, so the text goes in with the panel closed.
    fireEvent.click(lastButton());
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzzzqqqq" } });
    expect(openPanel().getByRole("button", { name: "Show 0 videos" })).toBeTruthy();
  });

  it("keeps a status line with the count, which follows a choice", () => {
    render(<App />);
    const panel = openPanel();
    fireEvent.click(chipIn(panel, "Genre", /^Tech & Apps/));
    expect(panel.getByRole("status").textContent).toBe(lastButton().textContent?.replace("Show ", ""));
  });
});

describe("closing the panel", () => {
  const ways: [string, () => void][] = [
    ["the last button", () => fireEvent.click(lastButton())],
    ["the close button", () => fireEvent.click(within(dialogElement()).getByRole("button", { name: "Close filters" }))],
    ["the dialog's own close (Esc, Back)", () => act(() => dialogElement().close())],
    ["a press on the backdrop", () => fireEvent.click(dialogElement())],
  ];

  it.each(ways)("by %s leaves every choice on and the controls out of the page", (_name, close) => {
    render(<App />);
    const panel = openPanel();
    fireEvent.click(chipIn(panel, "Genre", /^Tech & Apps/));
    fireEvent.click(panel.getByLabelText("Show watched"));
    const search = window.location.search;
    const totals = headerTotals();
    close();
    expect(dialogElement().hasAttribute("open")).toBe(false);
    expect(filtersButton().getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("group", { name: "Genre" })).toBeNull();
    expect(screen.queryByLabelText("Show watched")).toBeNull();
    expect(window.location.search).toBe(search);
    expect(headerTotals()).toBe(totals);
    expect(screen.getByRole("button", { name: "Remove filter Tech & Apps" })).toBeTruthy();
    // And it opens again with the choices still on.
    const again = openPanel();
    expect(chipIn(again, "Genre", /^Tech & Apps/).getAttribute("aria-pressed")).toBe("true");
    expect((again.getByLabelText("Show watched") as HTMLInputElement).checked).toBe(true);
  });

  it("is not closed by a press inside the panel", () => {
    render(<App />);
    const panel = openPanel();
    fireEvent.click(panel.getByRole("heading", { name: "Filters" }));
    fireEvent.click(panel.getByLabelText("Show hidden"));
    expect(dialogElement().hasAttribute("open")).toBe(true);
  });
});

describe("the count on the button", () => {
  it("reads Filters with nothing on, and Filters (n) for the n chips in the row", () => {
    render(<App />);
    expect(filtersButton().textContent).toBe("Filters");
    const panel = openPanel();
    fireEvent.click(chipIn(panel, "Genre", /^Tech & Apps/));
    expect(filtersButton().textContent).toBe("Filters (1)");
    fireEvent.click(chipIn(panel, "Length", /^5–20/));
    fireEvent.click(panel.getByLabelText("Show watched"));
    expect(filtersButton().textContent).toBe("Filters (3)");
    expect(activeChips()).toBe(3);
  });

  it("does not count the search, the grouping or the sort", () => {
    render(<App />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "a" } });
    const panel = openPanel();
    fireEvent.change(panel.getByLabelText("Group by"), { target: { value: "none" } });
    fireEvent.change(panel.getByLabelText("Sort"), { target: { value: "shortest" } });
    expect(filtersButton().textContent).toBe("Filters");
    expect(activeChips()).toBe(0);
  });
});

describe("Clear all in the panel", () => {
  it("clears what Clear filters clears, keeps group and sort, and leaves the panel open", () => {
    render(<App />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "a" } });
    const panel = openPanel();
    fireEvent.change(panel.getByLabelText("Sort"), { target: { value: "shortest" } });
    fireEvent.click(chipIn(panel, "Genre", /^Tech & Apps/));
    fireEvent.click(panel.getByLabelText("Show watched"));
    expect(filtersButton().textContent).toBe("Filters (2)");
    fireEvent.click(panel.getByRole("button", { name: "Clear all" }));
    expect(filtersButton().textContent).toBe("Filters");
    expect(window.location.search).toBe("?sort=shortest");
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("");
    expect(chipIn(panel, "Genre", /^All/).getAttribute("aria-pressed")).toBe("true");
    expect((panel.getByLabelText("Show watched") as HTMLInputElement).checked).toBe(false);
    expect(dialogElement().hasAttribute("open")).toBe(true);
  });
});

describe("a list that is not labelled yet", () => {
  it("shows the note about missing genres and formats inside the panel, and not on the closed page", () => {
    render(<App videos={UNLABELLED} imported />);
    const note = "Genres and formats appear here once your videos are labelled.";
    expect(screen.queryByText(note)).toBeNull();
    const panel = openPanel();
    expect(panel.getByText(note)).toBeTruthy();
    fireEvent.click(lastButton());
    expect(screen.queryByText(note)).toBeNull();
  });
});
