import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ClassifiedVideo, Video } from "shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { sampleLibrary } from "./data/sample";
import { formatDuration } from "./lib/duration";
import { filterVideos } from "./lib/library";
import { DEFAULT_VIEW_STATE } from "./lib/viewState";

// Every sample video is fully classified (web/src/data/sample.test.ts checks it).
const SAMPLE = sampleLibrary.videos as ClassifiedVideo[];

beforeEach(() => window.history.replaceState(null, "", "/"));
afterEach(() => vi.restoreAllMocks());

/** The filters are in a panel behind the "Filters" button: open it, unless it already is. */
function openFilters() {
  if (document.querySelector("dialog[open]") === null) fireEvent.click(screen.getByRole("button", { name: /^Filters/ }));
}

function closeFilters() {
  if (document.querySelector("dialog[open]") !== null) fireEvent.click(screen.getByRole("button", { name: "Close filters" }));
}

/** A control of the filters panel, found by its label, with the panel opened first. */
function field(label: string) {
  openFilters();
  return screen.getByLabelText(label);
}

function chip(row: string, name: RegExp) {
  openFilters();
  return within(screen.getByRole("group", { name: row })).getByRole("button", { name });
}

function headerTotals(): string {
  return document.querySelector(".header__totals")?.textContent ?? "";
}

function headerCount(): number {
  return Number.parseInt(headerTotals(), 10);
}

function cards(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>("article")];
}

function setSelect(label: string, value: string) {
  fireEvent.change(field(label), { target: { value } });
}

function video(id: string, lengthSeconds: number): Video {
  return {
    id,
    title: `Video ${id}`,
    channelName: "Channel",
    channelId: "c1",
    lengthSeconds,
    uploadedAt: "2024-01-01T00:00:00.000Z",
    firstSeenAt: "2024-01-02T00:00:00.000Z",
    genre: "Tech & Apps",
    subTopics: [],
    format: "Essay",
    energy: "Light",
    summary: "",
    viewCount: 1,
    watched: false,
    hidden: false,
  };
}

describe("App", () => {
  it("renders the page heading", () => {
    render(<App />);
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.textContent).toBe("Watch Later Organizer");
  });

  it("shows the sample-data banner and the count of everything shown", () => {
    render(<App />);
    expect(screen.getByText("Sample data")).toBeTruthy();
    expect(headerCount()).toBe(filterVideos(SAMPLE, DEFAULT_VIEW_STATE).length);
  });

  it("narrows the header count to a genre chip, widens with a second, and All clears the row", () => {
    render(<App />);
    const only = (genres: ClassifiedVideo["genre"][]) => filterVideos(SAMPLE, { ...DEFAULT_VIEW_STATE, genres }).length;
    fireEvent.click(chip("Genre", /^Tech & Apps/));
    expect(chip("Genre", /^Tech & Apps/).getAttribute("aria-pressed")).toBe("true");
    expect(headerCount()).toBe(only(["Tech & Apps"]));
    fireEvent.click(chip("Genre", /^History/));
    expect(headerCount()).toBe(only(["Tech & Apps", "History"]));
    expect(headerCount()).toBeGreaterThan(only(["Tech & Apps"]));
    fireEvent.click(chip("Genre", /^All/));
    expect(headerCount()).toBe(only([]));
    expect(chip("Genre", /^All/).getAttribute("aria-pressed")).toBe("true");
  });

  it("narrows further when a length chip is added to a genre chip", () => {
    render(<App />);
    fireEvent.click(chip("Genre", /^Tech & Apps/));
    const genreOnly = headerCount();
    fireEvent.click(chip("Length", /^5–20/));
    expect(headerCount()).toBe(
      filterVideos(SAMPLE, { ...DEFAULT_VIEW_STATE, genres: ["Tech & Apps"], lengths: ["5-20"] }).length,
    );
    expect(headerCount()).toBeLessThan(genreOnly);
  });

  it("shows section headings when grouped by channel and none when grouped by None", () => {
    render(<App />);
    setSelect("Group by", "channel");
    expect(screen.getAllByRole("heading", { level: 2 }).length).toBeGreaterThan(1);
    setSelect("Group by", "none");
    closeFilters(); // the panel has a heading of its own
    expect(screen.queryAllByRole("heading", { level: 2 }).length).toBe(0);
    expect(cards().length).toBe(SAMPLE.filter((v) => !v.hidden && !v.watched).length);
  });

  it("puts the shortest video first when sorted by Shortest", () => {
    render(<App />);
    setSelect("Group by", "none");
    setSelect("Sort", "shortest");
    const shortest = Math.min(...SAMPLE.filter((v) => !v.hidden && !v.watched).map((v) => v.lengthSeconds));
    expect(within(cards()[0]).getByText(formatDuration(shortest))).toBeTruthy();
  });

  it("filters as the person types and restores everything when the search is cleared", () => {
    render(<App />);
    const all = cards().length;
    const word = SAMPLE.find((v) => !v.hidden)?.title.split(" ")[0] ?? "";
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: word } });
    const expected = filterVideos(SAMPLE, { ...DEFAULT_VIEW_STATE, search: word }).length;
    expect(cards().length).toBe(expected);
    expect(expected).toBeLessThan(all);
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(cards().length).toBe(all);
  });

  it("suggests a video that fits, offers another, and says so when nothing fits", () => {
    const videos = [video("a", 600), video("b", 1200), video("c", 3000)];
    render(<App videos={videos} />);
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: "Suggest" }));
    const first = document.querySelector(".picker__title")?.textContent;
    expect(first).toBe("Video b");
    expect(document.querySelector(".picker__meta")?.textContent).toContain("1 of 2");
    fireEvent.click(screen.getByRole("button", { name: "Another" }));
    expect(document.querySelector(".picker__title")?.textContent).toBe("Video a");
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(document.querySelector(".picker__title")).toBeNull();

    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Suggest" }));
    expect(screen.getByText(/Nothing fits in 5 minutes/)).toBeTruthy();
  });

  it("shows the empty state when nothing matches and brings the cards back on Clear filters", () => {
    render(<App />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzzzqqqq" } });
    expect(screen.getByText("Nothing matches these filters")).toBeTruthy();
    expect(cards().length).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.queryByText("Nothing matches these filters")).toBeNull();
    expect(cards().length).toBeGreaterThan(0);
    expect(window.location.search).toBe("");
  });

  it("writes the view to the address bar", () => {
    render(<App />);
    expect(window.location.search).toBe("");
    fireEvent.click(chip("Genre", /^Tech & Apps/));
    setSelect("Sort", "longest");
    expect(window.location.search).toBe("?genre=Tech+%26+Apps&sort=longest");
  });

  it("starts in the view the address bar describes", () => {
    window.history.replaceState(null, "", "/?group=none&sort=shortest&genre=Music+%26+Relaxation");
    render(<App />);
    expect((field("Group by") as HTMLSelectElement).value).toBe("none");
    expect((field("Sort") as HTMLSelectElement).value).toBe("shortest");
    expect(chip("Genre", /^Music & Relaxation/).getAttribute("aria-pressed")).toBe("true");
    expect(headerCount()).toBe(filterVideos(SAMPLE, { ...DEFAULT_VIEW_STATE, genres: ["Music & Relaxation"] }).length);
  });

  it("dims a chip with no videos but still lets it be chosen", () => {
    render(<App videos={[video("a", 600)]} />);
    const empty = chip("Genre", /^History/);
    expect(empty.className).toContain("chip--empty");
    fireEvent.click(empty);
    expect(empty.getAttribute("aria-pressed")).toBe("true");
  });

  it("leaves watched videos out until Show watched is ticked", () => {
    const watched = { ...video("w", 300), watched: true };
    render(<App videos={[video("a", 600), watched]} />);
    expect(headerCount()).toBe(1);
    expect(screen.queryByText("Watched")).toBeNull();
    fireEvent.click(field("Show watched"));
    expect(headerCount()).toBe(2);
    expect(screen.getByText("Watched")).toBeTruthy();
  });

  it("leaves hidden videos out until Show hidden is ticked", () => {
    const hidden = { ...video("h", 300), hidden: true };
    render(<App videos={[video("a", 600), hidden]} />);
    expect(headerCount()).toBe(1);
    fireEvent.click(field("Show hidden"));
    expect(headerCount()).toBe(2);
    fireEvent.click(field("Show hidden"));
    expect(headerCount()).toBe(1);
  });

  it("opens the sample without its watched videos and Show watched brings them back", () => {
    render(<App />);
    const before = headerCount();
    fireEvent.click(field("Show watched"));
    expect(headerCount()).toBeGreaterThan(before);
  });
});

describe("pre-QA2 fixes (M1-S)", () => {
  const pickerRegion = () => screen.getByRole("region", { name: "I have some minutes" });
  const minutesInput = () => screen.getByRole("spinbutton") as HTMLInputElement;
  const searchBox = () => screen.getByRole("searchbox") as HTMLInputElement;
  const fewVideos = [video("a", 600), video("b", 1200), video("c", 3000)];

  it("S1: Suggest keeps the picker, its focus and its live region instead of remounting them", () => {
    render(<App videos={fewVideos} />);
    const input = minutesInput();
    const live = pickerRegion().querySelector("[aria-live]");
    expect(live).not.toBeNull();
    expect(live?.textContent).toBe("");
    fireEvent.change(input, { target: { value: "20" } });
    input.focus();
    fireEvent.submit(input.form as HTMLFormElement);
    expect(minutesInput()).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(pickerRegion().querySelector("[aria-live]")).toBe(live);
    expect(live?.textContent).toContain("Video b");
  });

  it("S1: pressing the Suggest button leaves the picker's input in place with its value", () => {
    render(<App videos={fewVideos} />);
    const input = minutesInput();
    fireEvent.change(input, { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: "Suggest" }));
    expect(minutesInput()).toBe(input);
    expect(input.value).toBe("20");
  });

  it("S2: Clear search returns focus to the search box", () => {
    render(<App />);
    fireEvent.change(searchBox(), { target: { value: "moon" } });
    const clear = screen.getByRole("button", { name: "Clear search" });
    clear.focus();
    fireEvent.click(clear);
    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
    expect(document.activeElement).toBe(searchBox());
  });

  it("S2: Clear filters returns focus to the search box", () => {
    render(<App />);
    fireEvent.change(searchBox(), { target: { value: "zzzzqqqq" } });
    const clear = screen.getByRole("button", { name: "Clear filters" });
    clear.focus();
    fireEvent.click(clear);
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
    expect(document.activeElement).toBe(searchBox());
  });

  it("S2: the picker's Clear returns focus to the minutes input and empties it", () => {
    render(<App videos={fewVideos} />);
    fireEvent.change(minutesInput(), { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: "Suggest" }));
    const clear = screen.getByRole("button", { name: "Clear" });
    clear.focus();
    fireEvent.click(clear);
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
    expect(document.activeElement).toBe(minutesInput());
    expect(minutesInput().value).toBe("");
  });

  it("S3: a throwing history.replaceState does not break the page", () => {
    vi.spyOn(window.history, "replaceState").mockImplementation(() => {
      throw new DOMException("Too many calls", "SecurityError");
    });
    render(<App />);
    const all = headerCount();
    fireEvent.click(chip("Genre", /^Tech & Apps/));
    expect(headerCount()).toBe(filterVideos(SAMPLE, { ...DEFAULT_VIEW_STATE, genres: ["Tech & Apps"] }).length);
    expect(headerCount()).toBeLessThan(all);
    expect(cards().length).toBe(headerCount());
  });

  describe("S4: channel filter chip", () => {
    const channelId = SAMPLE[0].channelId;
    const name = SAMPLE[0].channelName;
    const inChannel = filterVideos(SAMPLE, { ...DEFAULT_VIEW_STATE, channelIds: [channelId] }).length;
    const everything = filterVideos(SAMPLE, DEFAULT_VIEW_STATE).length;

    it("shows the channel's name, and removing it restores the full count", () => {
      expect(inChannel).toBeLessThan(everything);
      window.history.replaceState(null, "", `/?channel=${encodeURIComponent(channelId)}`);
      render(<App />);
      expect(screen.getByText(`Channel: ${name}`)).toBeTruthy();
      expect(headerCount()).toBe(inChannel);
      fireEvent.click(screen.getByRole("button", { name: `Remove channel filter ${name}` }));
      expect(screen.queryByText(`Channel: ${name}`)).toBeNull();
      expect(headerCount()).toBe(everything);
      expect(window.location.search).toBe("");
    });

    it("shows the id itself for a channel that no video has, and nothing without ?channel", () => {
      window.history.replaceState(null, "", "/?channel=UC-nobody");
      render(<App />);
      expect(screen.getByText("Channel: UC-nobody")).toBeTruthy();
      expect(screen.getByText("Nothing matches these filters")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Remove channel filter UC-nobody" }));
      expect(headerCount()).toBe(everything);
    });

    it("keeps the other channel when one of two is removed", () => {
      const other = SAMPLE.find((v) => v.channelId !== channelId) as ClassifiedVideo;
      window.history.replaceState(null, "", `/?channel=${encodeURIComponent(channelId)}&channel=${encodeURIComponent(other.channelId)}`);
      render(<App />);
      fireEvent.click(screen.getByRole("button", { name: `Remove channel filter ${name}` }));
      expect(screen.getByText(`Channel: ${other.channelName}`)).toBeTruthy();
      expect(screen.queryByText(`Channel: ${name}`)).toBeNull();
      expect(window.location.search).toBe(`?channel=${encodeURIComponent(other.channelId)}`);
    });

    it("shows no channel chip when no channel is chosen", () => {
      render(<App />);
      expect(screen.queryByText(/^Channel: /)).toBeNull();
    });
  });

  describe("M5: the row of filters that are on", () => {
    const row = () => screen.queryByRole("group", { name: "Filters that are on" });
    const inRow = () => within(screen.getByRole("group", { name: "Filters that are on" }));

    it("is not in the page when nothing is on", () => {
      render(<App />);
      expect(row()).toBeNull();
    });

    it("gains a chip for a genre, a length, a format, watched and hidden, in that order", () => {
      render(<App />);
      fireEvent.click(field("Show hidden"));
      fireEvent.click(field("Show watched"));
      setSelect("Format", SAMPLE[0].format);
      fireEvent.click(chip("Length", /^5–20/));
      fireEvent.click(chip("Genre", /^Tech & Apps/));
      const labels = [...(row() as HTMLElement).querySelectorAll(".chip__name")].map((el) => el.textContent);
      expect(labels).toEqual(["Tech & Apps", "5–20", SAMPLE[0].format, "Watched shown", "Hidden shown"]);
    });

    it("removes only the chip whose × is pressed, and the list and address bar follow", () => {
      render(<App />);
      fireEvent.click(chip("Genre", /^Tech & Apps/));
      fireEvent.click(field("Show watched"));
      fireEvent.click(inRow().getByRole("button", { name: "Remove filter Tech & Apps" }));
      expect(inRow().getByText("Watched shown")).toBeTruthy();
      expect(inRow().queryByText("Tech & Apps")).toBeNull();
      expect(window.location.search).not.toContain("genre");
      expect((field("Show watched") as HTMLInputElement).checked).toBe(true);
    });

    it("offers Clear all from two chips on, and it does what Clear filters does", () => {
      render(<App />);
      setSelect("Sort", "shortest");
      fireEvent.click(chip("Genre", /^Tech & Apps/));
      expect(within(row() as HTMLElement).queryByRole("button", { name: "Clear all" })).toBeNull();
      fireEvent.change(searchBox(), { target: { value: "a" } });
      fireEvent.click(field("Show watched"));
      const clearAll = inRow().getByRole("button", { name: "Clear all" });
      clearAll.focus();
      fireEvent.click(clearAll);
      expect(row()).toBeNull();
      expect(searchBox().value).toBe("");
      expect((field("Sort") as HTMLSelectElement).value).toBe("shortest");
      expect(document.activeElement).toBe(searchBox());
    });
  });

  it("S5: a number the address bar cannot hold leaves Suggest disabled", () => {
    render(<App videos={fewVideos} />);
    const suggest = screen.getByRole("button", { name: "Suggest" }) as HTMLButtonElement;
    fireEvent.change(minutesInput(), { target: { value: "99999999999999999999" } });
    expect(suggest.disabled).toBe(true);
    fireEvent.change(minutesInput(), { target: { value: "1.5" } });
    expect(suggest.disabled).toBe(true);
    fireEvent.change(minutesInput(), { target: { value: "45" } });
    expect(suggest.disabled).toBe(false);
  });

  it("S8: Clear filters keeps group, sort and the minutes, and brings the cards back", () => {
    render(<App />);
    setSelect("Group by", "channel");
    setSelect("Sort", "shortest");
    fireEvent.change(minutesInput(), { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: "Suggest" }));
    fireEvent.click(chip("Genre", /^Tech & Apps/));
    fireEvent.click(field("Show watched"));
    fireEvent.click(field("Show hidden"));
    fireEvent.change(searchBox(), { target: { value: "zzzzqqqq" } });
    expect(cards().length).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(cards().length).toBeGreaterThan(0);
    expect((field("Group by") as HTMLSelectElement).value).toBe("channel");
    expect((field("Sort") as HTMLSelectElement).value).toBe("shortest");
    expect(minutesInput().value).toBe("30");
    expect(searchBox().value).toBe("");
    expect(chip("Genre", /^All/).getAttribute("aria-pressed")).toBe("true");
    expect((field("Show watched") as HTMLInputElement).checked).toBe(false);
    expect((field("Show hidden") as HTMLInputElement).checked).toBe(false);
    expect(window.location.search).toBe("?group=channel&sort=shortest&minutes=30");
  });
});
