# Brief: M1-S

Written 2026-11-30 from the pre-QA2 review of the milestone diff (one `reviewer`; QA1 had no findings). Eleven
findings to apply. Three were the owner's call and are taken at the reviewer's recommended default, to be listed
for QA2: S4, S7, S8.

```
WP M1-S: Pre-QA2 fixes to the browse view (focus and announcements, address-bar safety, small clean-ups)
Level: implementer-deep (may delegate: no)
Milestone branch: m1-browse-ui at <sha>   (your worktree starts here)

First: run `git log --oneline -1`. If HEAD is not <sha>, run `git merge --ff-only m1-browse-ui`. Then
`node scripts/worktree-setup.mjs`, then `npm install`.

Goal: fix what a review of the browse view found before the owner's second round of testing. The app works and
was accepted at QA1; these are keyboard and screen-reader faults, two robustness holes, three behaviour changes
decided for the owner, and three clean-ups. Change nothing else a user can see.

Already known / ruled out (file:line from the review; verify each before changing it):
- S1. web/src/App.tsx:43 keys the picker on `state.minutes === null ? "off" : "on"`, so the first Suggest
  remounts MinutesPicker: focus drops to <body>, and the `aria-live` result (MinutesPicker.tsx:45-46) arrives
  already filled, which screen readers do not announce.
- S2. "Clear filters" (EmptyState.tsx:5, App.tsx:51), "Clear search" (SearchBox.tsx:17-18) and the picker's
  "Clear" (MinutesPicker.tsx:63-69) each remove the button that was pressed, so focus falls to <body>.
- S3. web/src/lib/useViewState.ts:8 calls `history.replaceState` in an effect on every change, unguarded.
  Browsers throw when it is called too often (Safari: 100 calls in 10 s); there is no error boundary, so a throw
  in the effect blanks the page.
- S4. `?channel=<id>` narrows the list (viewState.ts decodes it) but no control shows or removes it.
- S5. MinutesPicker.tsx:17-18 accepts any positive integer; the decoder (viewState.ts:64) accepts only a safe
  integer. 99999999999999999999 is accepted, written to the address bar, and rejected on reload.
- S6. web/src/styles/app.css:293 `.section__title` is a flex container with no `overflow-wrap`, so a long
  unbroken channel name scrolls the page sideways at 360 px.
- S7. app.css:212 `.chip--empty { opacity: 0.5 }` and app.css:224 `.chip__count { opacity: 0.8 }` put text on
  chips that still work below 4.5:1 contrast.
- S8. App.tsx:26-29 "Clear filters" resets to DEFAULT_VIEW_STATE, which also resets Group by, Sort and the
  picker.
- S10. web/src/lib/contract.test.ts:10-20, 32-35 and 37-53 cannot fail: they assert what the types guarantee.
- S11. contract.test.ts:70 `slug` is a second copy of `genreColorVar` (components/genreColor.ts) without its
  hyphen trimming. `components/genreColor.ts` and `components/totalTime.ts` are pure helpers in the components
  folder while `formatDuration` is in `lib/`.
- S12. app.css:152-159 `.search__input` repeats five declarations of `.field__control` (app.css:123-129).
- Reviewed and fine, do not rework: the `attempt` reset, functional setState, effect dependencies, keys, the
  disabled "Several formats" option, the header count's live region, `:focus-visible`, the grid at 360 px.
- Left for M3 on purpose: memoising cards, deferring the search text, plain comparison for date sorts.
- No new dependency. jest-dom and user-event are not installed; component tests use Testing Library's `render`,
  `screen`, `within`, `fireEvent`, and `document.activeElement` for focus.

Read only: web/src/App.tsx, web/src/App.test.tsx, web/src/components/** , web/src/lib/useViewState.ts and its
test, web/src/lib/viewState.ts and its test, web/src/lib/contract.test.ts, web/src/lib/duration.ts and its test,
web/src/styles/app.css, web/src/styles/tokens.css (read only)

You own: web/src/App.tsx, web/src/App.test.tsx, web/src/components/**, web/src/lib/useViewState.ts,
web/src/lib/useViewState.test.tsx, web/src/lib/viewState.ts (only to add and use `isValidMinutes`),
web/src/lib/viewState.test.ts, web/src/lib/contract.test.ts, web/src/lib/duration.ts, web/src/lib/duration.test.ts,
web/src/styles/app.css
You may create: web/src/lib/genreColor.ts and its test, a lib module for the total-time helpers and its test (or
put them in duration.ts), one small component for the channel chip if it is clearer than inlining it
You may delete: web/src/components/genreColor.ts, web/src/components/totalTime.ts and their tests, once moved
Don't touch: everything else. Near misses: web/src/lib/library.ts and its test, web/src/styles/tokens.css (if S7
truly needs a token that does not exist, use `--color-text-muted` and say so), web/src/data/**, shared/**,
web/src/main.tsx, package.json, docs/**, .claude/**, .github/**

Acceptance criteria:
1. S1: no remount on Suggest. After typing a number and pressing Enter or Suggest, focus stays where it was, and
   the `aria-live` wrapper for the result is in the DOM before the suggestion appears (rendered always, its
   contents conditional). "Clear filters" still empties the minutes field.
2. S2: after "Clear search" and after "Clear filters", focus is in the search input; after the picker's "Clear",
   focus is in the minutes input.
3. S3: a throwing `history.replaceState` does not break the page: the state still updates and the cards still
   filter.
4. S4: when `channelIds` is not empty, a removable chip per channel ("Channel: <name>", with a button named
   "Remove channel filter <name>") shows near the other filters, the name taken from the videos; removing it
   clears that id. An id that matches no video shows the id itself.
5. S5: one exported `isValidMinutes` (a safe integer above zero) in viewState.ts, used by both the decoder and
   the picker. 99999999999999999999 leaves Suggest disabled; 45 survives a reload (encode then decode).
6. S6: `.section__title` text wraps anywhere and can shrink (`min-width: 0` on its text), so a 40-character
   unbroken channel name does not widen the page.
7. S7: zero-count chips are dimmed by colour (`--color-text-muted`), not by opacity, and the count on a pressed
   chip is at full opacity. No opacity below 1 remains on any chip that can be pressed.
8. S8: "Clear filters" clears genres, lengths, formats, channelIds, search and hideWatched, and keeps group, sort
   and minutes.
9. S10: the three cannot-fail tests are removed from contract.test.ts; the label-order test and the token
   contrast test stay.
10. S11: `genreColorVar` lives in web/src/lib/, the total-time helpers live in web/src/lib/, each with its test
    moved beside it; contract.test.ts imports `genreColorVar` and has no `slug` of its own; nothing is left
    unused in components/.
11. S12: the search input uses `field__control` plus `search__input`; `.search__input` keeps only what differs.
    The search box looks the same.
12. `npm run check` exits 0, and nothing a user sees changes beyond criteria 1, 2, 4, 7 and 8.

Tests to write (name each after its item, for example "S2: Clear search returns focus to the search box"):
- S1: after Suggest, `document.activeElement` is still the minutes input (or the button pressed), and the live
  wrapper existed before the click;
- S2: the three focus cases;
- S3: with `history.replaceState` replaced by a function that throws, pressing a chip still changes the count;
- S4: rendering with `?channel=<a sample id>` shows the chip with the channel's name, and removing it restores
  the full count;
- S5: `isValidMinutes` cases in viewState.test.ts, and the disabled Suggest for the huge number;
- S8: group by Channel, sort Shortest, search "zzzz", Clear filters: the group and sort controls keep their
  values and the cards return.
S6, S7, S11 visuals and S12 cannot be asserted in jsdom; say so in the report and describe how to see each.

Rules that bite here: knip fails the check on an unused export or file, so remove what the moves leave behind
and export `isValidMinutes` only because the picker imports it; jscpd fails on duplicated blocks; component CSS
uses token variables only, no raw colour or size; lint is Biome with the formatter off, do not reformat lines
you are not changing; do not redirect command output to a file, pipe it (`npm run check 2>&1 | tail -5; echo
"exit=${PIPESTATUS[0]}"`); create no file in the repo root; never `git add -A`; use `git mv` for the moved files,
written without `2>&1`; one plain git command per shell call; never push.

If it does not fit: at about 110k tokens with criteria left, commit what works (check passing) and report
`partial` with exactly which S-items are done.

Validation: node scripts/worktree-setup.mjs; npx vitest run web/src; npm run check (exit code 0)
Budget: stop and report `partial` at about 150k tokens
Commit attribution line: Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
Report: the template in your agent definition (.claude/agents/implementer-deep.md), plus a "A user could notice"
list written as steps the owner can try by hand
```
