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
