# QA log

Hand-test findings from the owner. Each item records what was observed, what's wanted, and anything still
open. New findings go at the bottom with the next id. When an item is fixed, note the commit and the retest steps,
then mark it **Verified** once the owner has re-checked it. Read the log before fixing: an older item often
says why something is the way it is.

Status: **Open** → **Fixed** (awaiting retest) → **Verified**

Every fix a user can see also gets an automated check named after the QA id ("QA-005: …"). A decision the
owner makes in an item is marked *(Owner, YYYY-MM-DD)*.

---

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
