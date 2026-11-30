# Brief: M1-G

Written 2026-11-30. A tooling package outside the M1 feature work: it quiets false alarms from the root-level guard
*(Owner, 2026-11-30: "Allowlist + fix")*. Shares no file with M1-0, so it may run beside it.

```
WP M1-G: Root guard: accept the scratchpad, ignore heredoc bodies, keep deletes of allowlisted files held
Level: implementer (may delegate: no)
Milestone branch: m1-browse-ui at <sha>   (your worktree starts here)

First: run `git log --oneline -1`. If HEAD is not <sha>, run `git merge --ff-only m1-browse-ui`. Then
`node scripts/worktree-setup.mjs`.

Goal: `.claude/hooks/guard-root.mjs` is a PreToolUse hook that pauses for the owner's approval ("ask") before
anything changes a file in the project root, in a protected folder, or outside the project. It is stalling
background agents with prompts that protect nothing. Remove three causes without weakening what it guards.

Already known / ruled out:
- Evidence is in `.claude/logs/activity.log` (lines with `Guard  ASK`, 2026-11-29T20:04 to 22:05). Agents save
  check output to the session scratchpad, e.g.
  `C:/Users/USER/AppData/Local/Temp/claude/<id>/<session>/scratchpad/check.log`, and each redirect there is held
  as "outside the project folder".
- A command of the form `cat > file <<'EOF' ... EOF` had the `>` characters inside the heredoc body read as
  redirects (the guard reported writes to files named `v` and `q-p)`). `parseSegments` knows nothing about
  heredocs.
- `.claude/guard.json` now exists with an `allow` list of root files (package.json, CLAUDE.md and others).
  `classify` returns null for an allowlisted path whatever the operation, so `rm package.json` is no longer held.
  `guard-selftest.mjs` copies the project's real guard.json into its throwaway project, so its expectations
  depend on that list (see its `rootFile` helper).
- Your own edits to `.claude/hooks/**` will be held by this very guard for the owner's approval. That is expected;
  keep the number of separate edits low.

Contract you build on: the hook's input and output format, unchanged (stdin JSON with tool_name, tool_input, cwd;
stdout JSON with permissionDecision, or silent exit 0 to allow).

Read only: .claude/hooks/guard-root.mjs, .claude/hooks/guard-selftest.mjs, .claude/guard.json, docs/DEBUGGING.md
(the paragraph on the guard)

You own: .claude/hooks/guard-root.mjs, .claude/hooks/guard-selftest.mjs
You may create: nothing
Don't touch: everything else, in particular .claude/guard.json, .claude/settings.json, the other hooks and
hooks.test.mjs, package.json, docs/**

Acceptance criteria:
1. Scratchpad: a new config key `allowOutsidePaths` (a list of absolute folders; default: the `claude` folder
   under `os.tmpdir()`) names folders outside the project where writes, redirects, copies and deletes need no
   review. A path anywhere under one of them is allowed; every other outside path is held exactly as before
   (including a sibling such as `<tmpdir>/elsewhere.txt` and a `..` path that climbs out of an allowed folder).
   Comparison is case-insensitive on Windows and accepts both `/` and `\`, and the Git Bash form `/c/Users/...`.
2. Heredocs: the body of a heredoc (`<<EOF`, `<<'EOF'`, `<<"EOF"`, `<<-EOF`) is not parsed for commands or
   redirects. The command line that opens the heredoc is still checked (so `cat > Makefile <<'EOF'` is still
   held for the root file), and so is whatever follows the closing delimiter.
3. Allowlist: a path in `allow` needs no review when it is edited or written (the file tools, a redirect, tee,
   sed -i and the like) but is still held when it is deleted or moved (`rm`, `mv`, `Remove-Item`, `git rm`,
   `git mv` and the rest of DELETE_OR_MOVE) and when `git checkout`/`git restore` would discard its changes.
4. Nothing else changes: every existing self-test case still passes with the project's guard.json and also
   with no guard.json (run the self-test from a folder that has none).
5. `node .claude/hooks/guard-selftest.mjs` exits 0 and `npm run check` exits 0.

Tests to write (cases in guard-selftest.mjs): redirect to a file under `<tmpdir>/claude/x/scratchpad/` allowed;
Write tool to the same place allowed; `<tmpdir>/elsewhere.txt` still held; a `..` escape from the allowed folder
held; a heredoc whose body contains `>` and `rm -rf /` lines, written to a file in src/, allowed; the same heredoc
written to a new root file held; a command after the heredoc's closing line that deletes a root file held; `rm`
and `mv` of an allowlisted root file held while editing it is allowed (only when the config has an allow list;
give the self-test a fixed allow entry of its own if that is simpler than depending on the project's).

Rules that bite here: the guard must fail safe (an internal error answers "ask", never a silent allow); it is a
seatbelt, so when unsure a case is held; lint is Biome with the formatter off, do not reformat lines you are not
changing; never `git add -A`; one plain git command per shell call; never push.

Validation: node scripts/worktree-setup.mjs; node .claude/hooks/guard-selftest.mjs; npm run check (exit code 0)
Budget: stop and report `partial` at about 150k tokens
Commit attribution line: Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
Report: the template in your agent definition (.claude/agents/implementer.md)
```
