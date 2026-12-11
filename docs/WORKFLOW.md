# How a milestone is built

Each milestone runs in three phases with three gates for the owner. An orchestrator plans and coordinates; Opus
agents develop and review; Sonnet workers build scoped packages. Every agent works in its own git worktree. Why it
is set up this way is at the end.

**The principle:** more done per unit of usage, never faster. Nothing is time-sensitive, so the cheaper route wins
even when it is slower: the smallest model that fits, one package at a time, checks that cost no tokens before any
that do.

**Decisions are recorded here, not only in chat.** When the owner decides something about the process, it goes
into this file (or `CLAUDE.md`) marked *(Owner, YYYY-MM-DD)*, and the reason goes under "Why".

## The three phases

**1. Draft** (orchestrator with the owner). `docs/M<n>/M<n>.md` (from `docs/MILESTONE-TEMPLATE.md`) holds the
goals, every open decision as options with a recommendation, a sheet or mock-up for anything visual, the draft
hand-test list and the **work breakdown** (below).
→ **Gate 1: the owner approves.** Nothing else stops for the owner until QA1. A question that comes up
while building takes the recommended default where that's safe and is listed for QA1; only a truly blocking
question waits.

**2. Build** (no owner).
- **Contract first.** What every work package builds on is committed before any worker starts: shared types,
  interfaces and stubs, request or route names, style tokens, registry entries, shared helpers. The contract is
  code, so an Opus agent writes it from the spec. A worktree starts from its spawner's HEAD, so an agent sees only
  committed work.
- **One package at a time**, each merged and validated as it lands. Two or three at once only when they share no
  file and nothing one builds is needed by another.
- **Feature-complete.** End-to-end checks for everything a user can see (where the project has such a suite), the
  full run, push, open the PR, and post the QA1 hand-test list. → **Gate 2: QA1 by the owner** (findings go in
  `docs/QA.md`).

**3. QA** (no owner until QA2). The orchestrator turns findings into QA-NNN items and hands each fix out as a
work package. Each fix gets a check. Then the **`/simplify` pipeline on the whole milestone diff** (below), the
full end-to-end run, and a retest list (the fixes plus anything `/simplify` changed that a user could notice).
→ **Gate 3: QA2 by the owner.** Fixes from QA2 follow the usual QA-fix path, with no second pass. Then the
merge, which is the owner's: the orchestrator never merges a PR on its own.

**Heavy passes, twice per milestone:** the feature-complete pass before QA1 and the `/simplify` pass before QA2,
both above. The second has to come before QA2 so nothing reaches users untried. Between passes, `npm run check`
(before every commit) is the safety net.

**Autonomous run** (only when the owner says so, for a stated stretch): no phase stops for the owner. Gate 1
becomes the orchestrator's recommendation, recorded under "Decided without the owner" in the spec; QA1 becomes
the end-to-end checks plus an automated QA pass (findings logged in `docs/QA.md` as automated); QA2 becomes the
`/simplify` pipeline, the full end-to-end run and a retest list in the PR. Each milestone is pushed with a PR but
**never merged**.

## Who does what

| | Orchestrator (the main session, top model) | Opus `lead` | Opus `reviewer` | Sonnet `implementer` / `implementer-deep` |
|---|---|---|---|---|
| Work | design with the owner, specs, the work breakdown, briefs, choosing the level for each job, merges, the free checks, the gates, docs | development that needs judgment (an investigation, a contract, a cross-cutting change); leading a job split into Sonnet packages; the `/simplify` pipeline | every code and feature review, read-only, on a prepared diff | one scoped package: UI, plumbing, pure modules and unit tests (medium effort); core logic, interfaces and end-to-end checks (`-deep`, high effort) |
| May delegate | to Opus and to Sonnet | to Sonnet only | no | no |
| Where | the main checkout, on the milestone branch | its own worktree, from the milestone branch | read-only | its own worktree, from its spawner's branch |

**The orchestrator coordinates only.** It does no development and no review. After a merge it reads the report, the
list of files changed and the checks' exit codes; a judgement about code goes to a `reviewer`.

### The orchestrator's own edits

- **Always its own:** docs (specs, milestone docs, `docs/QA.md`, this file, `CLAUDE.md`), `handoff.md`, memory.
- **Code, only when all of these hold:**
  1. It came up in the orchestrator's own job: a conflict while merging, or a check that fails right after a merge
     (an unused export, a stale import, an allowlist line, a typo).
  2. The failing output already says what is wrong and what fixes it. Nothing to investigate, no choice to make.
  3. It is about 20 lines or fewer, in files the merge already touched.
- **Never:** a QA item, a feature, a review finding, or anything that came from a plan, however short the fix turns
  out to be. **If it could have been a brief, it is a brief.**
- **Every use is logged** as a ledger row ("Orchestrator edit": file, lines, why). More than two in one milestone
  is reported to the owner at the next gate, so the allowance cannot quietly grow.

### Protected content

This project has no protected folders *(Owner, 2026-11-29)*, so `protected` in `.claude/workflow.json` is empty and
the path guard is not registered. The one private file is `worker/.dev.vars` (local API keys): it is gitignored and
`.claude/settings.json` denies reading it. If held-out content ever appears, list its folder under `protected` and
describe it in `CLAUDE.md`.

## Choosing the level

Start each job at the cheapest level that plausibly fits, and move it up only when a report comes back partial or
wrong.

| The job | Goes to |
|---|---|
| One scoped package: named files, clear acceptance criteria | orchestrator → Sonnet, directly |
| Needs investigation, a design judgment, or a contract others build on | orchestrator → Opus `lead`, who does it itself |
| Several packages that depend on each other or share files; `/simplify` | orchestrator → Opus `lead` → Sonnet workers |
| A review | orchestrator (or a lead) → Opus `reviewer` |

- Every agent pays about 40k tokens before it does anything (measured once: a lead and one worker cost about 100k
  for a two-file job). A lead is worth it from about three packages, or when the job needs its judgment.
- A worker that reports `partial` because it ran out of room is followed by a fresh worker from its branch. One that
  reports `partial` or `blocked` because the approach was wrong goes up a level.

## Work breakdown

Each work package (WP) in `M<n>.md` has: an id (`M4.3-5a`), a level, the **files it owns**, the contract it builds
on, acceptance criteria, its validation commands, and what it depends on. Packages that touch the same file run one
after the other. Size each one to finish well under the worker limit (150k tokens of an agent's context); anything
bigger is split. What has worked: about three files of code per brief, named with line pointers or function names,
"read only these files", one or two fixes per package, and code in one package with its end-to-end checks in the
next. Before briefing a changed signature, find every caller.

### Brief template (the prompt an agent receives)

```
WP <id>: <title>          Level: implementer | implementer-deep | lead (may delegate: yes | no)
Milestone branch: <branch> at <sha>   (your worktree starts here)

Goal: <one paragraph: what the user or the code gains>
Already known / ruled out: <facts, so nothing is rediscovered>
Contract you build on: <types, requests, classes, routes already committed; file:line pointers>
Read only: <the files worth reading, and the area's doc>
You own: <files you may edit>          You may create: <new files>
Append-only: <allowlists and registries this package may add lines to>
Don't touch: everything else (list the near misses explicitly)

Acceptance criteria:
1. <observable behaviour, each one testable>
Tests to write: <which files, which cases>
Rules that bite here: <the rules, from CLAUDE.md or the area's doc, this WP is most likely to break>
Validation: node scripts/worktree-setup.mjs; targeted tests; npm run check (exit code 0)
Budget: stop and report `partial` at about 150k tokens
Commit attribution line: <the line for the agent's model>
Report: the template in the agent's definition (.claude/agents/)
```

## Merging across three levels

- A worker's worktree starts from the HEAD of whoever spawned it. So a lead **commits what its workers build on
  before it spawns them**, and its workers branch from the lead's branch.
- **The lead merges its workers** (`--no-ff`, into its own branch), validates each (chain B) and reports once.
- **The orchestrator merges only what it spawned**: a lead's branch, or a direct worker's. It never touches a
  lead's workers or their branches.
- After a merge the worktree is removed. Branches are kept, like every merged branch.

## Validation chains

**Free checks come first.** `npm run check` and the end-to-end suite cost no tokens, so they run before any model reads
a diff. A run is judged by its exit code and its last line, and nobody reads the log unless that line says
something failed.

**Chain A, the worker** (in `.claude/agents/implementer.md`): setup → tests for every criterion → only owned
files → `npm run check` judged by its exit code → self-review of the diff → commit on its branch (never push) →
the fixed report.

**Chain B, the lead, for each of its workers:**
1. `git merge --no-ff <worker-branch>` into the lead's branch, then `git worktree remove <path>`.
2. `npm run check`: exit 0 on the merged tree.
3. Read the diff against the brief: only owned files, every criterion met, the contract kept. Small fixes are the
   lead's own; bigger ones go back to the same worker or to a fresh one.
4. A ledger row for the worker, from its completion notice.

**Chain C, the orchestrator, for each branch it spawned:**
1. `git merge --no-ff <branch>` into the milestone branch, then `git worktree remove <path>`.
2. `npm run check`: exit 0 on the merged tree.
3. The report against the brief: status, files changed (`git diff --stat`) inside what the package owned, every
   criterion answered.
4. A review only where the free checks can't judge: a direct worker's core-logic or interface package, or a change
   a user sees that has no check yet. One `reviewer`, on the diff saved to a file.
5. "As built" and the ledger rows in `M<n>.md`; the WP table in `handoff.md`.

Three things that make a check or a prompt misleading *(found 2026-11-30)*:
- **Run chain C's check only when no other agent worktree exists.** Biome finds the `biome.json` inside
  `.claude/worktrees/<agent>/` and fails lint in the main checkout with "nested root configuration". With packages
  running side by side, merge both before judging the check.
- **A worktree needs `npm install` once a workspace or dependency has been added.** Its copied `node_modules` is
  stale, and knip then reports files as unused that are not. Briefs say so in their "First:" line.
- **In a worktree, `node_modules/web` is a copy of the main checkout's `web/`, not a link** *(found 2026-12-11,
  by `M5-2`'s worker)*. Two effects: knip reports `web/src/testSetup.ts` as an unused file there (the check then
  exits 1 at `dead` on a clean package; the merged tree decides), and a worktree's own change to `testSetup.ts`
  is not what its unit tests run. Briefs say so; a package that changes `testSetup.ts` copies it over
  `node_modules/web/src/testSetup.ts` in its worktree to test.
- **Do not redirect command output to a file.** The root guard holds a root-level path and any path given through
  a variable (`$TEMP`) for the owner's approval. Pipe it: `npm run check 2>&1 | tail -5; echo "exit=${PIPESTATUS[0]}"`.
  Only the session scratchpad folder, written as a literal path, passes.

- **The end-to-end run uses fixed ports (4317 to 4321 since M3)** *(found 2026-11-30)*. Two worktrees running
  `npm run check` at the same moment collide, and the later one fails at the `e2e` step with "already used". That
  is not the package's fault: the orchestrator's check on the merged tree decides. Briefs for packages that run
  side by side say so.

The end-to-end suite (`e2e/`, Playwright, since M2) is part of `npm run check`: it runs after the build, on two
static servers it starts and stops itself, so chain C needs no separate step and no server of its own. Never
merge while a check is running.

## Reviews and the /simplify pipeline

**A review** is one Opus `reviewer`, read-only, on a diff prepared as a file (`git diff <base>...HEAD`, leaving out
any protected folders), with the question it is asked to answer. Two reviewers only for a milestone-wide diff
(above about 3,000 lines), each with its own lens: correctness and contract; reuse and simplification. It returns
findings, never edits.

**`/simplify`** (the QA2 pass) is led by an Opus `lead`:
1. The orchestrator saves the milestone diff to a file and briefs the lead, after `npm run check` and the full
   end-to-end run are clean.
2. The lead reviews it (itself, or with one or two `reviewer`s for a large diff).
3. It sorts the findings: **apply**, **leave** (with the reason), **the owner's call**.
4. It splits "apply" into packages by the files they own, one after another where they share a file.
5. Sonnet workers build them from the lead's branch; the lead runs chain B on each.
6. It reports once: what was applied, what was left and why, the owner's calls, anything a user could notice
   (for the retest list), and the ledger rows.
7. The orchestrator runs chain C, then the full end-to-end run, and writes the retest list.

For a small code diff (a few hundred lines) one `reviewer` in place of the pipeline is enough.

## The ledger

Each milestone doc keeps one table, a row per package, so the cost of a merged package is visible:

| WP | Agent | Tokens | Outcome |
|---|---|---|---|
| `<id>` what it was | model and effort | from the completion notice | done / partial / blocked; merge commit |

A lead reports its workers' rows. An orchestrator edit (above) gets a row too.

## Context management

Sessions don't compact (turn auto-compact off in `/config`; it is a per-user setting); they restart from
`handoff.md`.

- **Orchestrator:** hands off at 250k tokens of context, ceiling 300k (`limits` in `.claude/workflow.json`; these
  suit a 1M-token window). The context guard (`.claude/hooks/context-guard.mjs`) warns after each tool call from
  the handoff point: finish the unit of work and run the **`handoff` skill** (check the tree, `npm run check`, commit
  what is finished, rewrite the Resume card to its template, print the next action, end with **HANDOFF READY**).
  Its Stop hook refuses to stop once until `handoff.md` has changed. The owner then types `/clear` and `go`.
- **Starting:** the SessionStart hook injects the Resume card and points to the **`start-session` skill** (check the
  card against `git status`, the log, `git worktree list`, anything left running and open PRs; list what is
  waiting on the owner; carry on from the next action).
- **Leads and workers:** stay under 150k. Past it the guard tells them to commit work in progress and report
  `partial`; whoever spawned them starts a fresh agent from that branch. No action by the owner needed.
- **The Resume card** (at most about 40 lines at the top of `handoff.md`, a fixed template): phase, milestone,
  branch, the WP table (id, level, status, branch, last commit), the next action, what is waiting on the
  owner. `handoff.md` is gitignored: it is the state of one checkout, not history.

## Guards and tools

| File | What it does |
|---|---|
| `.claude/agents/` | `lead` and `reviewer` (Opus), `implementer` and `implementer-deep` (Sonnet, no delegating) |
| `.claude/skills/` | `handoff` (end of a session) and `start-session` (after `/clear`) |
| `.claude/settings.json` | worktrees branch from HEAD; the hooks below; a permission allowlist so background agents don't stall |
| `.claude/workflow.json` | what the hooks need to know: the project's name, the word for the owner, the check command, the context limits, the protected folders |
| `.claude/hooks/guard-root.mjs` | PreToolUse: holds for the owner's approval any change to a root file, to `.git`, `.github`, `.claude` or `.vscode`, or outside the project. `.claude/guard.json` lists the root files that need no approval *(Owner, 2026-11-30: the routine ones are allowlisted, because approving each agent edit to `package.json` and the tool configs stalled the build)*. **Mode is `deny`** *(Owner, 2026-11-30)*: the guard refuses instead of asking, so no agent waits on the owner (one sat for hours on a single prompt) and an agent told no finds another way. A package that has to edit `.claude/` or `.github/` is the exception: the orchestrator asks the owner to set `"mode": "ask"` in `.claude/guard.json` for its duration, and its brief says to write each file once |
| `.claude/hooks/context-guard.mjs` | PostToolUse warnings at the handoff point and near the ceiling (agents at the worker limit); the Stop gate |
| `.claude/hooks/session-start.mjs` | on startup and `/clear`: the Resume card, and a pointer to `start-session` |
| `.claude/hooks/path-guard.mjs` | PreToolUse: denies reading or printing the protected folders, and patches that would carry them (registered only when something is protected) |
| `.claude/hooks/hooks.test.mjs` | their tests (`node --test .claude/hooks/hooks.test.mjs`, part of `npm run check`) |
| `.worktreeinclude` | the gitignored folders copied into new worktrees (dependencies) |
| `scripts/worktree-setup.mjs` | checks a worktree's dependencies, copies what's missing from the main checkout |

## Why

The process was worked out on another project (Rank & File, September to November 2026) and carried here. The
reasons, so a rule can be changed knowingly:

- **Three gates per milestone.** Hand tests after every step were the bottleneck; a draft approval and two QA
  rounds replaced them.
- **Worktrees, not separate clones.** One `.git` and native merges.
- **A PostToolUse hook watches the context.** A Stop hook can't see it grow, so the Stop hook only gates the
  handoff; no hook can run `/clear`, hence `/clear` and `go` by hand.
- **`/simplify` before QA2.** Run after the merge it once shipped changes users could see without anyone trying
  them first.
- **Checks and `/simplify` once per PR, not per fix.** Running the heavy passes after every QA fix cost far more
  than it caught.
- **Three levels of agents.** The orchestrator on the top model was doing development and review that a smaller
  model does as well for less. Each kind of work goes to the cheapest model that fits it, and the ledger shows what
  a merged package cost.
- **One scoped package skips the lead.** Nesting works (a worker starts from its lead's branch), and each agent
  costs about 40k tokens before any work.
- **Limits on the orchestrator's own edits.** Without them every edit ends up being "a 20-line fix the orchestrator
  just decides to take on".
- **Handoff at 250k, not 150k.** At 150k the handoffs came too early to get a unit of work done.
