# CLAUDE.md

Watch Later Organizer: a hosted web app that shows one person's YouTube Watch Later backlog broken down by genre,
length, channel and upload date, so choosing what to watch is easy. YouTube's API cannot read Watch Later, so the
list arrives through a bookmarklet; a Cloudflare Worker enriches it (YouTube Data API), classifies it (Gemini) and
stores it. The approved design is in `docs/PLAN.md`.

Four npm workspaces:

| Folder | What it is | Runs in |
|---|---|---|
| `web/` | Vite + React + TypeScript static site, deployed to GitHub Pages | the browser |
| `worker/` | Cloudflare Worker: auth, YouTube enrichment, Gemini classification, KV storage | Cloudflare (`wrangler`) |
| `shared/` | TypeScript source only (the `Video` record, genre, format and energy lists), imported by the others with no build step | wherever its importer runs, so no DOM, Node or Workers APIs |
| `bookmarklet/` | One inline script, bundled by esbuild into a `javascript:` URL | youtube.com, in the user's page |

## Commands

```
npm install                 # all workspaces
npm run dev:web             # Vite dev server
npm run dev:worker          # wrangler dev (reads worker/.dev.vars)
npm run check               # typecheck + lint + dead code + duplication + tests + build; run before saying a task is done and before every commit
npx vitest run worker/src/duration.test.ts -t "parses day-long"   # one test file / one test by name
npm run typecheck           # the fast half, while iterating (also: lint, dead, dup, test, build)
npm run deploy:worker       # publishes the Worker to Cloudflare (by hand, when a milestone is ready for QA); add `--dry-run` to see what it would upload
npm run e2e                 # Playwright (Chromium) on the built site; run `npm run build` first. Part of `check`.
```

Two folders are not workspaces but are covered by every check: `e2e/` (the Playwright suite, its config and the
servers it starts on ports 4317 to 4321: two builds of the site, the fixture, a local Worker and a stand-in for Google and YouTube) and `bookmarklet/fixtures/` (a hand-made Watch Later page with
YouTube's real structure and invented videos, and `loadFixture` for jsdom tests).

## Definition of done

- `npm run check` passes. If it fails, fix it or say plainly what is failing; do not report the task as complete.
- Changes are small and committed with a message that says why, not just what.
- New behaviour has a test, or you say why it does not.

## Conventions

- **Secrets never reach the repo or the browser.** API keys are Worker secrets (`wrangler secret put`); local values
  go in `worker/.dev.vars` (gitignored, do not read it). `worker/.dev.vars.example` lists the names. Nothing under
  `web/` or `bookmarklet/` may contain or request a key: the repo is public and both are shipped to the browser.
- Pure logic lives in small modules with a `*.test.ts` beside them; entry files (`main.tsx`, `index.ts`) stay thin.
- Tests are found by `vitest.config.ts` at the root: `{web,worker,bookmarklet}/src/**/*.test.{ts,tsx}`.
- Lint is Biome with the formatter off. Do not reformat files you are not changing.

## Gotchas

- The bookmarklet must stay self-contained: YouTube's content security policy blocks external scripts and uses
  Trusted Types, so no `innerHTML`, no dynamic `import()`, no fetching code.
- Each workspace has its own `tsconfig.json` because the globals differ (DOM for `web` and `bookmarklet`, Workers
  types for `worker`, none at all for `shared`). A new workspace needs adding to the root `typecheck` script, `knip.json`, `.jscpd.json`,
  `biome.json` and `vitest.config.ts`, or the checks silently skip it.
- The end-to-end run uses fixed ports, so two checks at once (two worktrees) collide at the `e2e` step. Specs are
  named `*.spec.ts` so vitest leaves them alone; Playwright's config sits in `e2e/` because the root guard refuses
  new root files.
- The bookmarklet's links (`bookmarklet/dist/*.txt`) are built files and do not exist when tests, typecheck or
  knip run. Nothing under `web/src` imports them: `web/vite.config.ts` reads one into `__BOOKMARKLET_LINK__`.
- `npm` holds install scripts for approval (`allowScripts` in `package.json`). A new dependency with an install
  script needs `npm approve-scripts <pkg>`; ask the owner first.
- jscpd only compares blocks of 8+ lines and 70+ tokens, so on small files it reports nothing. That is expected.
- TypeScript is version 7 (the native compiler). If an option is rejected, check `npx tsc --help` rather than
  assuming version 5 behaviour.

## Debugging

Activity log: `.claude/logs/activity.log`. See `docs/DEBUGGING.md`.

<!-- workflow:start -->
**This file is the core: what every session and every agent needs.** The detail is in one doc per area. Read the
doc for the area you are about to change (a brief names it):

| Doc | What it holds |
|---|---|
| `docs/WORKFLOW.md` | the process: phases and gates, who does what, briefs, merges, the heavy passes |
| `docs/PLAN.md` | the approved design: architecture, the three components, build order, what the owner sets up, known limits |
| `docs/DEBUGGING.md` | where the logs and transcripts are, and how to look at the running web app, Worker and bookmarklet |
| `docs/M2/watch-later-page.md` | the structure of YouTube's real Watch Later page (selectors, paging, the row's `data`), for anything that touches the bookmarklet's reading or the fixture |

Add a row per area doc as they come to exist (architecture, UI, end-to-end checks). New gotchas for briefs go into
those docs, not here.

Each milestone's plan, specs and build notes go in its own folder, `docs/M<n>/` (start from
`docs/MILESTONE-TEMPLATE.md`); `docs/QA.md` is the hand-test log for all of them.

## Orchestration

`docs/WORKFLOW.md` is the process. Three levels, each in its own worktree:

- **The orchestrator (the main session) coordinates only:** design with the owner, specs, the work breakdown,
  briefs, choosing the level for each job, merges, the free checks, the gates. It does no development and no
  review. Its own edits are docs, `handoff.md`, merge conflicts, and code only under the limits in WORKFLOW.md
  "The orchestrator's own edits".
- **Opus** (`lead`, `reviewer` in `.claude/agents/`) does the development that needs judgment and every review. A
  lead may hand packages to Sonnet workers branched from its own branch; it merges and validates them, and the
  orchestrator merges only the lead's branch.
- **Sonnet** (`implementer`, `implementer-deep`) builds scoped packages and never delegates.

Each job starts at the cheapest level that plausibly fits and moves up only when a report comes back partial or
wrong. Usage matters more than speed: one package at a time unless they share no files. Free checks (`npm run check`,
the end-to-end suite) come before any model review. Every package gets a ledger row (agent, tokens, outcome) in
the milestone doc.

Sessions restart from `handoff.md` instead of compacting: the context guard asks for a handoff at 250k tokens,
ceiling 300k; leads and workers wrap up at 150k. The `handoff` skill ends a session; the SessionStart hook starts
the next one with `start-session`.

Milestones stop for the owner at three gates only: draft approval, QA1 and QA2. There are no hand-test stops
between them.

## Working rules

- `npm run check` before every commit. Judge it, and an end-to-end run, by the exit code and the last line.
- Every change or fix a user can see gets an automated check.
- Offer the owner choices as options with a recommended default. Record each decision in the repo, marked
  *(Owner, YYYY-MM-DD)*, not only in chat.
- QA findings live in `docs/QA.md`: append there, and read it before fixing.
- When a lint tool flags something that is used by name, allowlist it; don't delete it.

## Git

- One branch per milestone, and a PR for the owner to merge after testing. The orchestrator never merges a PR
  on its own. Merged branches are kept.
- Commit named files only; never `git add -A`.
<!-- workflow:end -->
