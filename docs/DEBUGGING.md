# Debugging Claude's work

When something looks wrong, go from cheapest to most detailed.

## 1. What changed?

```
git status
git diff            # uncommitted changes
git log --oneline -10
git checkout -- <file>   # undo one file's uncommitted edits
```

Claude Code also has `/rewind` to roll back to an earlier point in the conversation.

## 2. What did Claude do?

`.claude/logs/activity.log` has one line per action: time, session, event, ok/FAIL, tool, summary.

```
Get-Content .claude\logs\activity.log -Wait -Tail 20        # live (PowerShell)
Select-String FAIL .claude\logs\activity.log                # only failures
```

In VS Code, the **Log Viewer** extension is already set up to watch this file (Activity Bar → Log Viewer →
"Claude activity", then toggle follow tail).

Lines starting `Guard  ASK` or `Guard  DENY` are actions the root-level guard held for review, with the reason. If
Claude seems stuck, check these first. Adjust what the guard protects in `.claude/guard.json`.

## 3. Is Claude's setup what I think it is?

Inside Claude Code: `/hooks` (loaded hooks), `/permissions` (allow/deny rules), `/mcp` (servers and status),
`/context` (what is using the context window), `/doctor` (installation health), `/status`.

From a terminal: `claude mcp list`, and `claude --debug` to start a session with verbose logging.

## 4. Full transcript

Every session is saved as JSONL under
`~/.claude/projects/C--Users-USER-Desktop-Claude-Projects-YouTube-Watch-Later-UI/<session-id>.jsonl`. It has every
message and tool call. Search it when the activity log is not enough.

## 5. Is the project itself healthy?

Run `npm run check`. If it passes locally but CI fails, compare Node versions first (`.nvmrc` says 24).

## 6. Is the running app healthy?

- **Web:** `npm run dev:web`, then the browser's console and network tab.
- **Worker, local:** `npm run dev:worker` prints each request and any exception. `GET /health` should return
  `{"ok":true}`.
- **Worker, deployed:** `npx wrangler tail -c worker/wrangler.jsonc` streams live logs from Cloudflare.
- **Bookmarklet:** it runs inside the YouTube tab, so its errors appear in that tab's console, not the app's.
