# The Watch Later page, as read on 2026-11-30

Read by the orchestrator through the Claude in Chrome extension on the owner's signed-in
`https://www.youtube.com/playlist?list=WL` (desktop Chrome, interface language `en`), per M2 decision 6 a. Only
structure was read: every title, name, id and number below is a placeholder (`x` for a letter, `9` for a digit).
Nothing from the real list is saved here or anywhere else. The fixture page (`M2-0`) is written from this with
invented videos.

## The list

```
ytd-playlist-video-list-renderer
  div#contents
    ytd-playlist-video-renderer      × N      (one per video, in list order)
    ytd-continuation-item-renderer   × 0 or 1 (always the last child while more can load)
```

- The first load has 100 rows and one `ytd-continuation-item-renderer` (a spinner; its `div#button` is hidden).
- Scrolling the window (`document.scrollingElement` is `html`) to the bottom loads the next 100 within about two
  seconds. **When the last page has loaded the continuation element is gone from the document.** That is the
  end-of-list signal: no `ytd-continuation-item-renderer` under the list renderer, and the row count stable.
- Rows are not recycled: after scrolling, every row is still in the document.

## One row

```
ytd-playlist-video-renderer
  div#index-container
    yt-formatted-string#index                    "9"   position, starting at 1
  div#content > div#container
    ytd-thumbnail#thumbnail
      a#thumbnail  href="/watch?v=VIDEOID&list=WL&index=N&pp=…"
        yt-image > img                           src on i.ytimg.com
        div#overlays
          ytd-thumbnail-overlay-time-status-renderer  overlay-style="DEFAULT"
            div.thumbnail-overlay-badge-shape
              badge-shape  aria-label="9 minutes, 9 seconds"
                div.ytBadgeShapeText             "9:99" | "99:99" | "9:99:99"
            div#time-status [hidden]
              span#text  aria-label="…"          the same clock text again
          (also: playback-status, resume-playback and now-playing overlays, each with its own text)
    div#meta
      h3  aria-label="<title>"
        a#video-title  href="/watch?v=VIDEOID&list=WL&index=N&pp=…"  title="<title>"   text = <title>
      ytd-video-meta-block
        div#metadata > div#byline-container
          ytd-channel-name#channel-name
            div#container > div#text-container
              yt-formatted-string#text  title="<channel name>"
                a  href="/@handle"               text = <channel name>
          yt-formatted-string#video-info
            span "99K views"   span "•"   span "9 years ago"
```

What held for all 129 rows of the real list:

- `a#video-title` exists; its `title` attribute equals its trimmed text; its `href` has `v=` with an 11-character
  id.
- `ytd-thumbnail-overlay-time-status-renderer .ytBadgeShapeText` holds a clock time. The renderer's whole
  `textContent` contains the clock text **twice** (the badge and the hidden `span#text`), so read the one element,
  not the renderer.
- `overlay-style` was `DEFAULT` on every row (no live streams, premieres or Shorts were on the list, so those
  values are unobserved).

What varied:

- **Channel link:** 127 rows link to `/@handle`, one to `/channel/UC…`, and **one row has no channel at all**:
  `yt-formatted-string#text` is there with `is-empty` and an empty `title`, and no `<a>`. (A playable video: an
  auto-generated or music item.) So the channel name and id must both be allowed to be missing.
- **The channel id is usually not in the markup**: the link is the handle. See "The row's data" below.

## The header

```
ytd-playlist-header-renderer
  ytd-playlist-byline-renderer
    div.metadata-stats
      yt-formatted-string.byline-item   span "999"  span " videos"
      yt-formatted-string.byline-item   "No views"
      yt-formatted-string.byline-item   span "Last updated on "  span "xxx 9, 9999"
```

- The header count **includes unavailable videos**; the list does not show them. On the real list the header said
  7 more than the rows loaded, and a `ytd-alert-with-button-renderer` was visible above the list (its
  `yt-formatted-string#text` says unavailable videos are hidden; it has a dismiss button).
- So with YouTube's default setting, **private and deleted videos have no row**. The number of them is the header
  count minus the rows, once the whole list has loaded. Their rows appear only if the user chooses "Show
  unavailable videos" in the playlist menu; that markup was not observed (the menu was not touched).

## The row's data (an alternative to reading the markup)

Each `ytd-playlist-video-renderer` element carries a `data` property (YouTube's own renderer object), readable by
a bookmarklet because it runs in the page's own script world:

| `el.data.…` | Type | Held on |
|---|---|---|
| `videoId` | string | 129 of 129, equal to the `v=` in the title link |
| `lengthSeconds` | string of digits | 129 of 129 |
| `isPlayable` | boolean | 129 of 129, all `true` |
| `title.runs[0].text` | string | all |
| `index.simpleText` | string | all |
| `shortBylineText.runs[0].text` | string | 128 (absent on the row with no channel) |
| `shortBylineText.runs[0].navigationEndpoint.browseEndpoint.browseId` | `UC…` channel id | 128 |
| `lengthText.simpleText` | clock text | all |

It is undocumented and can change without notice, like the markup. It is the only place the `UC…` channel id is
found for most rows.
