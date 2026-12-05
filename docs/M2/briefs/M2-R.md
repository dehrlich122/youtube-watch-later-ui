# Brief: M2-R (the pre-QA2 review, two reviewers)

Written 2026-11-30. QA1 had no findings (`docs/QA.md`, Session 3), so the QA phase starts at the review of the
milestone diff. `npm run check` exits 0 on `m2-import` at `a8afd34`, end-to-end included.

**Split by area, not by lens** (decided by the orchestrator, a departure from `docs/WORKFLOW.md`, which gives each
of two reviewers the whole diff with one lens): the code diff is 8,182 lines, which does not fit one reviewer's
150k budget on top of its start-up cost. Each reviewer gets about half and answers both questions on it. What
this loses is a reviewer seeing a duplicate that spans the two halves; each is told where the seam is.

| Reviewer | Diff file (in the session scratchpad) | Lines |
|---|---|---|
| `M2-Ra` | `m2-diff-a-bookmarklet-shared-e2e.patch`: `bookmarklet/`, `shared/`, `e2e/` | 3,421 |
| `M2-Rb` | `m2-diff-b-web.patch`: `web/`, root tool configs | 4,723 |

```
WP M2-R<a|b>: Pre-QA2 review of the M2 diff, <area>          Level: reviewer (read-only)
Milestone branch: m2-import at a8afd34 (the main checkout; read files there, edit nothing)

Goal: before the owner's second round of testing, find what is wrong or needlessly complicated in the code M2
added. The app works: the owner imported a real Watch Later list by hand and reported no problem, and the full
check passes. So the worth of this review is in what tests and a happy-path hand test do not show.

The diff: <path>, made with `git diff main...m2-import -- <paths>`. Read it once, in full. Open a file in the
checkout only to settle a specific doubt.

Two questions, answer both:
1. Correctness and contract. Does the code do what `docs/M2/M2.md` ("Decisions", "As built") says, on inputs a
   real user or the real YouTube page can produce? Edge cases, error paths, state that can get out of step,
   accessibility of anything a user operates, tests that cannot fail or that assert the wrong thing.
2. Reuse and simplification. Duplicated logic, a helper that already exists elsewhere, code or exports that
   nothing needs, a module doing two jobs, a simpler way to the same behaviour. Not style, not formatting.

Already known / ruled out:
- `web/src/lib/import.ts`, `storage.ts` and `importLog.ts` were reviewed after M2-2 and three findings fixed in
  M2-2f (positions checked by the validator; the log writing a full entry when it is out of step; a video in
  both the list and the archive kept once). The shallow shape checks on load were left on purpose. Do not redo
  that review; look at those files only for what later packages changed around them.
- Known and accepted limits: the list lives in one browser until M3; the number of unreadable rows is in the
  bookmarklet's box, not in the payload; no genre or format controls for an imported list.
- The bookmarklet must stay self-contained (no `innerHTML`, no dynamic import, no fetching code): YouTube's
  content security policy and Trusted Types. Its build fails if a bundle holds them.
- The seam with the other reviewer: `shared/src/export.ts` (payload, validator, hand-off message names) is in
  diff A and is used by `web/src/lib/receiveImport.ts` and `useHandoff.ts` in diff B. Say so if the two sides
  look as if they could disagree, or if one side seems to repeat what the other has.
- jscpd only compares blocks of 8+ lines and 70+ tokens, so smaller repeats pass the check.

Read only: the diff file; `docs/M2/M2.md`; for diff A also `docs/M2/watch-later-page.md`. Do not read
`worker/.dev.vars`.

Rules that bite here: you edit nothing and commit nothing; do not redirect command output to a file; if you run a
test to confirm a finding, run that one file with `npx vitest run <file>`, not `npm run check` (the end-to-end
step uses fixed ports).

Report: the template in your agent definition (.claude/agents/reviewer.md). For each finding: an id (Ra1… or
Rb1…), file:line, what happens and on what input, whether you confirmed it by running something, the smallest
fix, and one of **apply** / **leave** (with the reason) / **the owner's call** (with your recommended default).
Mark any fix that would change something a user can see. Order by how much it matters; leave out anything you
would not spend a worker's time on. End with what you looked at and found fine, in a few lines.
Budget: stop and report at about 150k tokens, saying what you did not reach.
```
