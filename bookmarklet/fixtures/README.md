# Watch Later fixture

`watch-later.html` is a stand-in for `https://www.youtube.com/playlist?list=WL`, with the element structure in
`docs/M2/watch-later-page.md`. Everything in it is invented (ids, titles, channels). A script at the bottom builds
the page from one `VIDEOS` array, without `innerHTML`, and sets each row's `data` property the way YouTube does.

## Rows

| # | Video id | Length | What it is there to exercise |
|---|---|---|---|
| 1 | `fxtAAAAAA01` | `4:05` (245) | the m:ss clock; a `/@alpha-demo` channel link; the channel's `UC…` id only in `data` |
| 2 | `fxtAAAAAA02` | `12:34` (754) | the mm:ss clock |
| 3 | `fxtAAAAAA03` | `1:02:03` (3723) | the h:mm:ss clock; the same channel as row 1 |
| 4 | `fxtAAAAAA04` | `10:01` (601) | a channel linked as `/channel/UC…` (no handle) |
| 5 | `fxtAAAAAA05` | `3:08` (188) | no channel: `#text` with `is-empty` and an empty `title`, no `<a>`, no `data.shortBylineText` |
| 6 | `fxtAAAAAA06` | `30:05` (1805) | a title with an ampersand, straight quotes, an apostrophe and `<live>` that must stay plain text |
| 7 | `fxtAAAAAA07` | `0:59` (59) | non-Latin title and channel name (Japanese, Cyrillic, accents) |
| 8 | `fxtAAAAAA08` | `10:00` (600) | a whole number of minutes |
| 9 | `fxtAAAAAA09` | `10:05:00` (36300) | a two-digit hour field |
| 10 | `fxtAAAAAA10` | `1:00:00` (3600) | exactly one hour |
| 11 | `fxtAAAAAA11` | `0:03` (3) | a very short video |
| 12 | `fxt_AAAA-12` | `15:20` (920) | a video id with `_` and `-` |

Every row also has:

- the clock text **twice** inside `ytd-thumbnail-overlay-time-status-renderer` (the visible `.ytBadgeShapeText` and the
  hidden `#time-status #text`), so reading the renderer's `textContent` gives the wrong answer;
- the playback-status ("Watched"), resume-playback ("Resume playing") and now-playing ("Now playing") overlays, each
  with its own text;
- `a#video-title` with `title` equal to its text, and a `href` with `v=<id>`.

The header says **15 videos** while the list has 12 rows, and the `ytd-alert-with-button-renderer` ("Unavailable
videos are hidden") sits above the list: 3 videos have no row. The fixture has no live or premiere rows (the real list
had none either), so a row with no length is not covered.

## Paging

- Without a query the 12 rows are all there and there is no `ytd-continuation-item-renderer`.
- `?pageSize=N` starts with N rows and a `ytd-continuation-item-renderer` as the last child of `#contents`. When the
  window is scrolled to the bottom, the next N rows are appended after about 300 ms (the continuation moves to the
  end again); when none are left the continuation element is removed. Rows are never recycled.
- Rows are 240px tall, so a page of 4 or more rows scrolls in a real browser.

## Using it

- Unit tests: `import { loadFixture } from "../fixtures/loadFixture"`, then `loadFixture()` or
  `loadFixture({ pageSize: 5 })` returns the `Document` (address `https://www.youtube.com/playlist?list=WL`, script
  run). jsdom has no layout, so `document.defaultView.dispatchEvent(new Event("scroll"))` counts as "at the bottom".
- End-to-end: `e2e/` serves this folder on port 4318 and routes the YouTube address to it.
