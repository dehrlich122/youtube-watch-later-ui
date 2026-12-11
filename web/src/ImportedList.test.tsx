// The browse view on a list that came from the bookmarklet: videos with a title, usually a channel and a length, and
// no genre, format, summary or upload date. Every video here is invented.
import { fireEvent, render, screen, within } from "@testing-library/react";
import { LABELS_VERSION, type Video } from "shared";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "./App";
import { T0, storedVideo } from "./lib/importTestBuilders";

const LIST: Video[] = [
  storedVideo("aaaaaaaaaaa", { title: "Zeta talk", channelName: "Chan One", channelId: "UC-one", lengthSeconds: 600, position: 1 }),
  storedVideo("bbbbbbbbbbb", { title: "Mid talk", channelName: "Name Only", lengthSeconds: 1500, position: 2 }),
  storedVideo("ccccccccccc", { title: "Alpha talk", position: 3 }),
  storedVideo("ddddddddddd", { title: "Delta talk", lengthSeconds: 300, position: 4 }),
  storedVideo("eeeeeeeeeee", { title: "Gone video", unavailable: true, position: 5 }),
];

beforeEach(() => window.history.replaceState(null, "", "/"));

const renderImported = (videos: Video[] = LIST) => render(<App videos={videos} imported />);
const cards = () => [...document.querySelectorAll<HTMLElement>("article")];
const cardOf = (title: string) => cards().find((card) => card.textContent?.includes(title)) as HTMLElement;
// The filters sit in a panel behind the "Filters" button: these open it, unless it already is open.
const openFilters = () => {
  if (document.querySelector("dialog[open]") === null) fireEvent.click(screen.getByRole("button", { name: /^Filters/ }));
};
const closeFilters = () => {
  if (document.querySelector("dialog[open]") !== null) fireEvent.click(screen.getByRole("button", { name: "Close filters" }));
};
const field = (label: string) => {
  openFilters();
  return screen.getByLabelText(label);
};
const optionsOf = (label: string) => [...(field(label) as HTMLSelectElement).options].map((option) => option.value);
const countText = () => document.querySelector(".header__totals")?.textContent ?? "";
const sectionNames = () => [...document.querySelectorAll(".section__name")].map((name) => name.textContent);
const selectValue = (label: string) => (field(label) as HTMLSelectElement).value;
const choose = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });

describe("controls for a list with no genre, format or upload date", () => {
  it("renders no genre chips, format control or upload-date sort, and says genres and formats come later", () => {
    renderImported();
    openFilters();
    expect(screen.queryByRole("group", { name: "Genre" })).toBeNull();
    expect(screen.queryByLabelText("Format")).toBeNull();
    expect(optionsOf("Group by")).toEqual(["none", "channel", "length"]);
    expect(optionsOf("Sort")).toEqual(["saved-newest", "saved-oldest", "shortest", "longest"]);
    expect(screen.getByText("Genres and formats appear here once your videos are labelled.")).toBeTruthy();
  });

  it("keeps the length chips, the search box, the minutes picker and the Show watched and Show hidden boxes", () => {
    renderImported();
    openFilters();
    expect(screen.getByRole("group", { name: "Length" })).toBeTruthy();
    expect(screen.getByRole("searchbox")).toBeTruthy();
    expect(screen.getByRole("spinbutton")).toBeTruthy();
    expect(screen.getByLabelText("Show watched")).toBeTruthy();
    expect(screen.getByLabelText("Show hidden")).toBeTruthy();
  });

  it("shows the genre controls, not the format ones, when some video has a genre", () => {
    renderImported([...LIST, storedVideo("fffffffffff", { title: "Classified", genre: "Music & Relaxation" })]);
    openFilters();
    expect(screen.getByRole("group", { name: "Genre" })).toBeTruthy();
    expect(screen.queryByLabelText("Format")).toBeNull();
    expect(optionsOf("Group by")).toEqual(["none", "genre", "channel", "length"]);
    expect(selectValue("Group by")).toBe("genre");
    expect(screen.getByText("Formats appear here once your videos are labelled.")).toBeTruthy();
  });

  it("shows the format control and the upload sorts when some video has a format and an upload date", () => {
    renderImported([...LIST, storedVideo("fffffffffff", { title: "Classified", format: "Essay", uploadedAt: T0 })]);
    openFilters();
    expect(screen.getByLabelText("Format")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Genre" })).toBeNull();
    expect(optionsOf("Group by")).toContain("format");
    expect(optionsOf("Sort")).toContain("uploaded-newest");
    expect(screen.getByText("Genres appear here once your videos are labelled.")).toBeTruthy();
  });

  it("hides the channel grouping when no video has a channel", () => {
    renderImported([storedVideo("aaaaaaaaaaa", { title: "Lone", lengthSeconds: 60 })]);
    expect(optionsOf("Group by")).toEqual(["none", "length"]);
    expect(selectValue("Group by")).toBe("none");
    closeFilters(); // the panel has a heading of its own
    expect(document.querySelectorAll("h2").length).toBe(0);
  });

  it("opens on the channel grouping, the largest section first and 'No channel' last", () => {
    renderImported();
    expect(selectValue("Group by")).toBe("channel");
    expect(sectionNames()).toEqual(["Chan One", "Name Only", "No channel"]);
    expect(window.location.search).toBe("");
  });

  it("counts only the videos that are available, and shows them in Watch Later order", () => {
    window.history.replaceState(null, "", "/?group=none");
    renderImported();
    expect(Number.parseInt(countText(), 10)).toBe(4);
    expect(cards().map((card) => card.querySelector("h3")?.textContent)).toEqual([
      "Zeta talk",
      "Mid talk",
      "Alpha talk",
      "Delta talk",
    ]);
  });

  it("filters by length, searches, and sorts with the length missing last", () => {
    window.history.replaceState(null, "", "/?group=none");
    renderImported();
    choose("Sort", "shortest");
    expect(cards().map((card) => card.querySelector("h3")?.textContent)).toEqual([
      "Delta talk",
      "Zeta talk",
      "Mid talk",
      "Alpha talk",
    ]);
    openFilters();
    fireEvent.click(within(screen.getByRole("group", { name: "Length" })).getByRole("button", { name: /^5–20/ }));
    expect(cards().map((card) => card.querySelector("h3")?.textContent)).toEqual(["Delta talk", "Zeta talk"]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "name only" } });
    expect(cards().length).toBe(0);
  });

  it("shows every control, and no note, for the sample", () => {
    render(<App />);
    openFilters();
    expect(screen.getByRole("group", { name: "Genre" })).toBeTruthy();
    expect(screen.getByLabelText("Format")).toBeTruthy();
    expect(optionsOf("Group by")).toEqual(["none", "genre", "channel", "length", "format"]);
    expect(optionsOf("Sort").length).toBe(6);
    expect(document.querySelector(".filters__note")).toBeNull();
  });
});

describe("videos labelled under an older genre list", () => {
  // "Gaming" and "Sports" stand for names from the list before QA-006: a `classification`, no `labelsVersion`.
  const old = (id: string, title: string, genre: string) =>
    storedVideo(id, { title, enrichment: "found", classification: "done", genre: genre as never, format: "Vlog", summary: "Old words.", lengthSeconds: 600 });
  const current = storedVideo("ccccccccccc", { title: "Current", enrichment: "found", classification: "done", labelsVersion: LABELS_VERSION, genre: "History", lengthSeconds: 600 });

  it("QA-006: shows them as unlabelled, under 'No genre yet', with no chip for the old name", () => {
    renderImported([old("aaaaaaaaaaa", "First", "Gaming"), old("bbbbbbbbbbb", "Second", "Sports"), current]);
    expect(selectValue("Group by")).toBe("genre");
    expect(sectionNames()).toEqual(["History", "No genre yet"]);
    expect(cards().length).toBe(3);
    openFilters();
    const genres = within(screen.getByRole("group", { name: "Genre" }));
    expect(genres.queryByRole("button", { name: /^Gaming/ })).toBeNull();
    expect(genres.queryByRole("button", { name: /^Sports/ })).toBeNull();
    expect(genres.getByRole("button", { name: /^History/ })).toBeTruthy();
    expect(document.body.innerHTML).not.toMatch(/--genre-(gaming|sports)/);
    expect(document.body.textContent).not.toContain("Old words.");
  });

  it("QA-006: a list with only old labels has no genre controls and says labels are coming", () => {
    renderImported([old("aaaaaaaaaaa", "First", "Gaming"), old("bbbbbbbbbbb", "Second", "Sports")]);
    expect(cards().length).toBe(2);
    openFilters();
    expect(screen.queryByRole("group", { name: "Genre" })).toBeNull();
    expect(screen.queryByLabelText("Format")).toBeNull();
    expect(screen.getByText("Genres and formats appear here once your videos are labelled.")).toBeTruthy();
    expect(document.body.innerHTML).not.toMatch(/--genre-(gaming|sports)/);
  });
});

describe("view states the list cannot honour", () => {
  it("ignores a genre and a format filter and an upload sort, without rewriting the address", () => {
    window.history.replaceState(null, "", "/?genre=Kids&format=Essay&sort=uploaded-newest");
    renderImported();
    expect(Number.parseInt(countText(), 10)).toBe(4);
    expect(selectValue("Sort")).toBe("saved-newest");
    expect(window.location.search).toBe("?genre=Kids&format=Essay&sort=uploaded-newest");
  });

  it("groups by channel when the address asks for genre or format", () => {
    for (const group of ["genre", "format"]) {
      window.history.replaceState(null, "", `/?group=${group}`);
      const { unmount } = renderImported();
      expect(selectValue("Group by")).toBe("channel");
      expect(sectionNames()).toEqual(["Chan One", "Name Only", "No channel"]);
      unmount();
    }
  });

  it("lets None be chosen and keeps it across a reload", () => {
    const first = renderImported();
    choose("Group by", "none");
    expect(window.location.search).toBe("?group=none");
    first.unmount();
    renderImported();
    expect(selectValue("Group by")).toBe("none");
    closeFilters(); // the panel has a heading of its own
    expect(document.querySelectorAll("h2").length).toBe(0);
  });

  it("keeps a chosen Length grouping across a reload too", () => {
    const first = renderImported();
    choose("Group by", "length");
    first.unmount();
    renderImported();
    expect(selectValue("Group by")).toBe("length");
    expect(sectionNames()).toEqual(["5–20", "20–60", "No length"]);
  });
});

describe("channel chips on a list with channels known by name only", () => {
  it("names the chip and narrows the list for a channel known only by its name", () => {
    window.history.replaceState(null, "", `/?channel=${encodeURIComponent("name:Name Only")}`);
    renderImported();
    expect(screen.getByText("Channel: Name Only")).toBeTruthy();
    expect(cards().length).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "Remove channel filter Name Only" }));
    expect(cards().length).toBe(4);
    expect(window.location.search).toBe("");
  });

  it("names the chip 'No channel' and narrows the list to videos with no channel", () => {
    window.history.replaceState(null, "", "/?channel=none");
    renderImported();
    expect(screen.getByText("Channel: No channel")).toBeTruthy();
    expect(cards().length).toBe(2);
  });

  it("still finds a channel by its id", () => {
    window.history.replaceState(null, "", "/?channel=UC-one");
    renderImported();
    expect(screen.getByText("Channel: Chan One")).toBeTruthy();
    expect(cards().length).toBe(1);
  });
});

describe("the card of an imported video", () => {
  it("is one link to the video on YouTube, opening in a new tab, named by its title", () => {
    renderImported();
    const link = screen.getByRole("link", { name: /Zeta talk/ });
    expect(link.getAttribute("href")).toBe("https://www.youtube.com/watch?v=aaaaaaaaaaa");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(cardOf("Zeta talk").querySelectorAll("a").length).toBe(1);
    expect(document.querySelectorAll("article a").length).toBe(4);
  });

  it("shows the real thumbnail, lazy-loaded and with an empty alt, under the length badge", () => {
    renderImported();
    const card = cardOf("Zeta talk");
    const image = card.querySelector("img") as HTMLImageElement;
    expect(image.getAttribute("src")).toBe("https://i.ytimg.com/vi/aaaaaaaaaaa/mqdefault.jpg");
    expect(image.getAttribute("loading")).toBe("lazy");
    expect(image.getAttribute("alt")).toBe("");
    expect(card.querySelector(".card__block")?.contains(image)).toBe(true);
    expect(card.querySelector(".card__length")?.textContent).toBe("10:00");
  });

  it("falls back to the plain block, keeping the length badge, when the image fails to load", () => {
    renderImported();
    const card = cardOf("Zeta talk");
    fireEvent.error(card.querySelector("img") as HTMLImageElement);
    expect(card.querySelector("img")).toBeNull();
    expect(card.querySelector(".card__block--plain")).not.toBeNull();
    expect(card.querySelector(".card__length")?.textContent).toBe("10:00");
    expect(cardOf("Mid talk").querySelector("img")).not.toBeNull();
  });

  it("has no genre label for a video with no genre, and no length badge or channel line when it has neither", () => {
    renderImported();
    expect(document.querySelector(".card__genre")).toBeNull();
    const bare = cardOf("Alpha talk");
    expect(bare.querySelector(".card__length")).toBeNull();
    expect(bare.querySelector(".card__channel")).toBeNull();
    expect(cardOf("Zeta talk").querySelector(".card__channel")?.textContent).toBe("Chan One");
  });

  it("is a plain block with its genre label, and not a link, in the sample", () => {
    render(<App />);
    expect(document.querySelectorAll("article a").length).toBe(0);
    expect(document.querySelector("article img")).toBeNull();
    expect(document.querySelector("article .card__genre")?.textContent).toBeTruthy();
    expect(screen.getByText("Sample data")).toBeTruthy();
  });

  it("carries no 'Sample data' banner when the list is imported", () => {
    renderImported();
    expect(screen.queryByText("Sample data")).toBeNull();
  });
});

describe("the minutes picker on an imported list", () => {
  const suggest = (minutes: string) => {
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: minutes } });
    fireEvent.click(screen.getByRole("button", { name: "Suggest" }));
  };

  it("leaves no stray separator when the pick has no channel name, and links to the video", () => {
    renderImported();
    suggest("5");
    expect(document.querySelector(".picker__meta")?.textContent).toBe("5:00 · 1 of 1");
    const link = within(document.querySelector(".picker__result") as HTMLElement).getByRole("link", { name: "Delta talk" });
    expect(link.getAttribute("href")).toBe("https://www.youtube.com/watch?v=ddddddddddd");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("shows the channel when there is one, and never picks a video with no length", () => {
    renderImported();
    suggest("60");
    expect(document.querySelector(".picker__meta")?.textContent).toBe("Name Only · 25:00 · 1 of 3");
    const titles = [document.querySelector(".picker__title")?.textContent];
    for (let i = 0; i < 3; i++) {
      fireEvent.click(screen.getByRole("button", { name: "Another" }));
      titles.push(document.querySelector(".picker__title")?.textContent);
    }
    expect(titles).toEqual(["Mid talk", "Zeta talk", "Delta talk", "Mid talk"]);
  });

  it("does not link the suggestion for the sample", () => {
    render(<App />);
    suggest("600");
    expect(document.querySelector(".picker__title")?.textContent).toBeTruthy();
    expect(within(document.querySelector(".picker__result") as HTMLElement).queryByRole("link")).toBeNull();
  });
});
