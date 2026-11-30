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
