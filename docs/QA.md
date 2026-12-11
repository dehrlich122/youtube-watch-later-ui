# QA log

Hand-test findings from the owner. Each item records what was observed, what's wanted, and anything still
open. New findings go at the bottom with the next id. When an item is fixed, note the commit and the retest steps,
then mark it **Verified** once the owner has re-checked it. Read the log before fixing: an older item often
says why something is the way it is.

Status: **Open** → **Fixed** (awaiting retest) → **Verified**

Every fix a user can see also gets an automated check named after the QA id ("QA-005: …"). A decision the
owner makes in an item is marked *(Owner, YYYY-MM-DD)*.

---

## Session 1 — 2026-11-30 · M1 browse the backlog on sample data (`m1-browse-ui`) · QA1

No findings. The owner ran the eleven-step hand-test list in PR #1 on the live site and reported: "Tested those,
they work well enough." *(Owner, 2026-11-30)*

The choices listed for confirmation in PR #1 (the 11 formats, energy names Light / Medium / Deep, the default
view, multi-select genre and length chips with a single-choice format menu, the picker suggesting the longest fit
first, natural title order, the genre colours) drew no objection and stand as built. This is the orchestrator's
reading of that reply, not a point-by-point confirmation; any of them can be reopened as a QA item.

## Session 2 — 2026-11-30 · M1, retest list for QA2 (`m1-browse-ui`, merge `2c6ca2f`)

No QA1 items to retest. This list covers what the pre-QA2 pass (`M1-S`) changed that a user could notice. Each has
an automated check in `web/src/App.test.tsx` named after its item (S1, S2, S4, S5, S8), except the two looks (S6,
S7), which a unit test cannot see.

1. **Clear filters keeps the view** (S8, decided for the owner): group by Channel, sort Shortest, search "zzzz",
   press "Clear filters". The cards return and Group by, Sort and the minutes stay as set. Before, everything
   reset.
2. **Empty chips** (S7, decided for the owner): a genre or length with a count of 0 is grey text instead of
   faded, and still works when pressed.
3. **Channel link** (S4, decided for the owner): open the site with `?channel=UC-sample-channel-01` on the end of
   the address. A "Channel: name ×" chip shows under the Length row; × brings the full list back.
4. **Keyboard focus** (S1, S2): type 20 in the minutes box and press Enter: the cursor stays in the box. Press
   "Clear search" or "Clear filters": the cursor lands in the search box. Press the picker's "Clear": it lands in
   the minutes box.
5. **Minutes limit** (S5): type 99999999999999999999: Suggest stays disabled. 45 works and survives a reload.
6. **Nothing else moved:** a quick pass over the QA1 list on a phone, in particular grouping by Channel (S6
   changed how long section titles wrap) and the search box (S12 changed its CSS, not its look).

**QA2 result:** no findings reported; the owner said to merge PR #1 *(Owner, 2026-11-30)*. The three choices
decided for the owner (items 1 to 3) stand.

Not hand-testable here: the guarded address-bar update (S3) only shows in Safari under very fast input; it has
an automated check.

## Session 3 — 2026-11-30 · M2 import the real Watch Later list (`m2-import`, `a8afd34`) · QA1

No findings. After the twelve-item hand-test list in `docs/M2/M2.md` was posted, the owner reported: "So it's
working for me :)" *(Owner, 2026-11-30)*

This is the orchestrator's reading of that reply as a pass of the whole list, not a point-by-point confirmation
(in particular item 3, the count matching YouTube's, and item 8, the pop-up-blocked copy and paste route, were not
reported on separately). Any of them can be reopened as a QA item. With no fixes to hand out, the milestone goes
straight to the pre-QA2 pass.

## Session 4 — 2026-11-30 · M2, retest list for QA2 (`m2-import`)

No QA1 items to retest. This list covers what the pre-QA2 pass changed that a user could notice: the fixes from
three reviews of the milestone diff and one review of the fixes (`docs/M2/M2.md`, "Pre-QA2 review"; the ids
below are the review items). Each has an automated check named after its id unless it says otherwise. On a
computer, in Chrome, signed in to YouTube, on https://dehrlich122.github.io/youtube-watch-later-ui/.

**First: the bookmark changed.** Delete the "Import Watch Later" bookmark and drag the new one from the Import
page. The old one still imports, but has none of the fixes in items 2 to 5.

1. **The import still works** (everything): open Watch Later, click the bookmark. The app tab ends on "Your list
   is imported" and the first line now reads "Read N videos on Watch Later." (Rb6, *Owner, 2026-11-30*). The count
   on "See your list" plus the number said to be private or deleted equals YouTube's count at the top.
2. **Leaving the Import page no longer loses the import** (Rb3, Ra1): click the bookmark, and while the YouTube
   box is still counting, click "Back to the list" in the app tab. When the box says Done the cards are your
   real list, without a reload, and Import shows the summary.
3. **Stopping tells the app** (Ra2, Rd2, decided for the owner): click the bookmark, and while it counts, close
   the small box on YouTube. The app tab says "Stopped on the YouTube tab. Nothing was imported." instead of
   staying on "Reading your list". The same when the YouTube tab is reloaded or closed mid-count.
4. **Another playlist is not sent as Watch Later** (Ra4): click the bookmark, and while it counts, open a
   different playlist from YouTube's own menu. The box says to open Watch Later first, and nothing is imported.
   Easiest on a long list; skip it if the count finishes too fast.
5. **The box by keyboard** (Ra3): with pop-ups blocked for youtube.com, click the bookmark. When "Copy the list"
   appears it already has focus: Enter copies. Paste it into the Import page as before.
6. **Two tabs stay in step** (Rb2): with the app already open in one tab, import from YouTube (which opens a
   second). Go back to the first tab: it shows the imported list and, on Import, the new count, without a
   reload.
7. **Forget, by keyboard** (Rb4, Rb5, Rd1): on Import, Tab to "Forget this list" and press Enter: focus is on
   "Keep it". Enter: focus is back on "Forget this list". Again, then "Yes, forget it": focus is on "Your list was
   forgotten", and the "Your list is imported" summary is gone. Paste a list: the "forgotten" line goes.
8. **Coming back to Import does not jump** (Rd6): after an import, go to the list and back to Import. The
   summary is there, and the page does not scroll or move focus to it.
9. **An unreadable import log is kept** (Rb1, decided for the owner): only if you are comfortable in DevTools.
   Application → Local Storage → set `wlo.importLog` to `{not json`, reload, open Import. Where "Download import
   log" was: the reason, "Download the log as it is" and "Start a new log". Paste a list: the summary adds "The
   import log could not be read, so this import was not added to it." and the stored value is unchanged. "Start a
   new log", "Yes, start a new log": the next import is logged again. Skipping this is fine; it is fully covered
   by automated checks.
10. **Looks** (Rc1, Rc2; no unit test can see these, two end-to-end checks hold them): the "Copied list" box uses
    the app's font, not a typewriter one. On the list, Tab to a card: the blue ring goes all the way round it,
    over the thumbnail too.
11. **Nothing else moved:** a quick pass over the QA1 list, items 4 to 6 and 10 to 12.

Confirmed: what an unreadable log offers (item 9) *(Owner, 2026-11-30)*.

Decided for the owner in this pass, to confirm or reopen: telling the app
when the YouTube tab goes away (item 3); running the end-to-end suite under YouTube's Trusted Types rule (Ra5,
tests only, nothing to see).

**QA2 result:** no findings; the owner reported "all good proceed" *(Owner, 2026-11-30)*, which the orchestrator
read as a pass of the list, confirmation of the two remaining choices made for them (telling the app when the
YouTube tab goes away; Trusted Types in the end-to-end suite), and the word to merge PR #2. Not a point-by-point
confirmation: any item can be reopened as a QA item.

Known and left, not faults to report: the app tab reloaded at the moment the list arrives shows the list but no
summary; on the local dev server only, a first import can read "Nothing has changed since your last import"
(Rd4). Not hand-testable: the 10-second wait for the app's confirmation (Ra1b) and the "13 of 12" count (Ra6).

## Session 5 — 2026-12-05 · M3 sign in, and the list on every device (`m3-signin-sync`, `739a5e8`) · QA1

The list is "Hand-test list for QA1" in `docs/M3/M3.md`, tested on the published site against the deployed
Worker.

**QA1 result:** steps 1 to 11 and 13 to 15 all passed, no findings *(Owner, 2026-12-05)*. **Step 12 (the second
allowlisted account sees its own empty list) was not tested**: her sign-in needs her. It is carried to the QA2
retest list. The end-to-end suite covers the same thing against the local Worker (`e2e/sync.spec.ts`).

The owner's calls *(Owner, 2026-12-05)*:

- Signed out, the Import page keeps its link to the list page; no Google button there.
- The Watched and Hide buttons on the cards are fine as they are.
- The deployed Worker keeps `http://localhost:5173` as an allowed origin.

Known and left, not faults to report: two devices marking within about a second of each other can lose one mark;
an address with a non-ASCII character cannot be allowlisted; a video YouTube no longer has leaves the list during
"Getting details" with nothing saying why.

## Session 6 — 2026-12-05 · M3, retest list for QA2 (`m3-signin-sync`)

QA1 had no findings and the /simplify pass changed no code (`docs/M3/M3.md`, "M3-S"), so the site and the Worker
are exactly what was tested at QA1. `npm run check` exits 0 on `739a5e8`, the last commit that changed code, and
the check on PR #3 passed on GitHub.

**The retest list is the one step QA1 could not do:**

1. **Her account** (step 12 of the QA1 list). On any device, sign in at
   https://dehrlich122.github.io/youtube-watch-later-ui/ with the second allowlisted Google account. Expect: her
   email in the header and "Your list is empty.", not your list. Sign out, sign in as yourself: your list is
   back, unchanged.
   - If Google refuses her sign-in ("Access blocked"): her address is missing from the test users of the OAuth
     app, or the app needs publishing (`docs/M3/setup.md`, "If something goes wrong").
   - If the app says the account has no access: her address is not in `ALLOWED_EMAILS` as typed.

Then the merge of PR #3, which is the owner's.

**QA2 result:** passed. "It's all working for her" *(Owner, 2026-12-05)*: the second account signs in and works.
No findings.

## Session 7 — 2026-12-05 · M4 Gemini labels each video (`m4-genres`, `45111df`) · QA1

The list is "Hand-test list for QA1" in `docs/M4/M4.md`, tested on the published site against the deployed
Worker, on both real lists (every video labelled "done", none skipped).

**QA1 result:** "went through everything it's working" *(Owner, 2026-12-05)*. The labelling pass ran on the live
Worker without the CPU error the spec warned of. One finding, QA-006.

### QA-006 · The genre list does not fit a real list · Verified

- **Area:** the genre list (`shared/src/video.ts` `GENRES`), the labelling instruction, the stored labels.
- **Observed:** the 20 genres were chosen for the sample and did not fit a real list: two of them each held
  several unrelated kinds of video, some subjects had no genre of their own and were spread over others or fell
  in "Other", and a few genres were nearly empty. (Read from a stored list with the owner's leave. What was on
  the list, and the counts, are kept out of the repository: reworded 2026-12-11 at the owner's request.)
- **Wanted:** this list *(Owner, 2026-12-05)*, and every stored video labelled
  again against it:
  Productivity & Planning · Psychology & Mental Health · Philosophy · Mindset & Manifestation · German Learning ·
  Daily Life & Vlogs · Travel & Places · Cities & Urban Planning · History · Art, Books & Culture ·
  Painting & Drawing · Food & Cooking · Health & Fitness · Money & Finance · Math & Data · Tech & Apps · Comedy ·
  News & Society · Music & Relaxation · Film & TV · Kids · Other.
- **Notes:** the owner's calls *(Owner, 2026-12-05)*:
  - "Just Philosophy is fine, no need for stoicism specifically."
  - Mindset & Manifestation stays apart from Psychology, and Math & Data from Money & Finance.
  - "German Learning" is videos that teach German only; a video in German about something else goes by its subject.
  - Kids gets a genre.
  - One list for every account; a subject with no genre goes to "Other".
  - Not asked for, offered: a language filter beside the genres, from the language YouTube gives. A later
    milestone if wanted.
  - The other QA1 questions (the summary on cards, a second try for skipped videos, the format list, how often a
    label is wrong) got no remark; they stay as the spec has them. No video was skipped.
- **Fixed** in `30b86af` (2026-12-05): the new list, and a version on each video's labels so everything stored is
  labelled again by the ordinary loop (`docs/M4/M4.md`, "M4-7"). Awaiting retest.
- **Verified** by the owner, 2026-12-11.

## Session 8 — 2026-12-05 · M4, retest list for QA2 (`m4-genres`)

QA1 had one finding, QA-006. Since QA1: the new genre list and the second labelling (`M4-7`), and the review's
tidy-ups (`M4-S`), which change nothing a user sees. `npm run check` exits 0 on the merged tree. The Worker is
deployed from this branch and the site published by its push.

1. **Open the site with the second account.** The list shows under "No genre yet" (or grouped by channel) and a
   line counts "Labelling: n of N". It takes several passes; if it stops with "Today's labelling limit is used up…",
   that is the daily limit and it carries on the next day when the site is opened.
2. **When the line has gone:** the Genre chips are the new 21 and "Other"; no old name (Travel, Personal
   Development, Gaming…) appears anywhere. The group counts add up to the list.
3. **Look through the new genres.** German Learning should hold lessons only; a German travel documentary
   belongs in Travel & Places.
4. **"Other" and "No genre yet":** how many are left in each, and what they are. A video under "No genre yet"
   after the labelling has ended is one the model failed on; it is not sent again as things stand (decision below).
5. **Reload, and open it on the phone:** no "Labelling" line, the same genres.
6. **Sign in as yourself:** your list is labelled again the same way.
7. **The sample page** (signed out) shows the new genres and colours.

To decide:

- **A second try for videos left under "No genre yet"** (from step 4). Recommended: only if the re-label leaves
  some; the first run left none.
- **The list itself:** rename, merge or split anything now that the real groups can be seen. A change is another
  version raise and a labelling of everything again, this time mostly without descriptions (`docs/M4/M4.md`,
  "M4-7"), so it is worth collecting changes and making them once.
- Carried from the review, neither urgent: the five copies of `isRecord`; the Worker's CPU on a much larger list.

Then the merge of PR #4, which is the owner's.

**QA2 result:** passed. "It's working." *(Owner, 2026-12-11)* No findings. This is the orchestrator's reading of
that reply as a pass of the whole list, not a point-by-point confirmation; any item can be reopened as a QA item.
The two questions under "To decide" got no remark and stay as they are: no second try for videos left under
"No genre yet", and the genre list as it stands.

## Session 9 — 2026-12-11 · M5 filters behind a panel (`m5-filter-panel`, `0c91fed`) · QA1

The list is "Hand-test list for QA1" in `docs/M5/M5.md` (six steps on the phone, five on the laptop, and five
things to decide that each have a default in place), tested on the published site. The Worker is unchanged.

**QA1 result:** passed, no findings. *(Owner, 2026-12-11)* The owner answered the five things to decide and
reported nothing else: leave the long sheet as it is; the 32 px × on a chip is fine; "Clear all" empties the
search box too; "Filters" stays as the label; on Android, Back closes the sheet and a drag down does not reload
("Checked on android working fine"). Each keeps the default in place, so there is no fix package. Taking the
eleven steps as passed is the orchestrator's reading of a reply that named no fault, not a point-by-point
confirmation; any step can be reopened as a QA item (the next is QA-007).

## Session 10 — 2026-12-11 · M5, retest list for QA2 (`m5-filter-panel`, merge `a8091ed`)

QA1 had no findings, so there is no fix to retest. Since QA1: the pre-QA2 pass (`M5-S`, `docs/M5/M5.md`), which
removed repeats in the tests and in the panel's source and changes nothing a user sees. `npm run check` exits 0
on the merged tree, and the panel was looked at in a browser after the stylesheet change. The Worker is
unchanged; the site is published by this branch's push.

1. **A glance is enough:** open the site, open "Filters", choose two filters, close. The sheet, its last row
   ("Clear all", "Show N videos") and the chips under the search box look and work as they did at QA1.

To decide (each has "leave it" as the default; neither is a fault):

- **Which name a channel's chip shows** when a channel was renamed between two imports, or has an id and no
  name: the chip and the "Group by Channel" heading follow different rules today, as they did before M5.
  Recommended: leave it until it is seen on the real list.
- **A thousands separator in the list's counts** ("Show 1,204 videos"). The import page's count has one, the
  list's counts do not. Recommended: leave it.

Then the merge of PR #6, which is the owner's.

**QA2 result:** not yet.

<!-- One section per QA round:

## Session 1 — YYYY-MM-DD · M1 <title> (`<branch>`)

### QA-001 · <what is wrong, in a few words> · Open

- **Area:** <the part of the product>
- **Observed:** <what happened, and where in the code it comes from if known>
- **Wanted:** <what should happen>
- **Notes:** <constraints, related items, questions for the owner>
- **Fixed** in `<sha>` (YYYY-MM-DD): <one line on how>. Awaiting retest.
- **Retest:** <the steps, and what should be seen>
- **Verified** by the owner, YYYY-MM-DD.
-->
