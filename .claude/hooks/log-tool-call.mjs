#!/usr/bin/env node
// Claude Code hook: append one readable line per event to .claude/logs/activity.log.
// Wire it to SessionStart, PostToolUse, PostToolUseFailure and Stop (see settings.json).
// It never fails the hook: logging must not be able to break a session.
import { appendFileSync, mkdirSync, statSync, renameSync } from "node:fs";
import { join } from "node:path";

const MAX_BYTES = 2_000_000;
const clip = (text, n = 200) => {
  const flat = String(text ?? "").replace(/\s+/g, " ").trim();
  return flat.length > n ? `${flat.slice(0, n)}…` : flat;
};

let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => (raw += chunk));
process.stdin.on("end", () => {
  try {
    const p = raw ? JSON.parse(raw) : {};
    const event = p.hook_event_name ?? "?";
    const input = p.tool_input ?? {};
    const summary = clip(
      input.command ?? input.file_path ?? input.pattern ?? input.url ?? input.description ?? input.prompt ?? "",
    );
    const failed = event === "PostToolUseFailure" || p.tool_response?.is_error === true;
    const session = String(p.session_id ?? "").slice(0, 8);
    const fields = [new Date().toISOString(), session, event, failed ? "FAIL" : "ok", p.tool_name ?? "-", summary];
    if (failed && p.error) fields.push(`error: ${clip(p.error)}`);

    const dir = join(p.cwd ?? process.env.CLAUDE_PROJECT_DIR ?? process.cwd(), ".claude", "logs");
    const file = join(dir, "activity.log");
    mkdirSync(dir, { recursive: true });
    try {
      if (statSync(file).size > MAX_BYTES) renameSync(file, join(dir, "activity.old.log"));
    } catch {
      // no log yet
    }
    appendFileSync(file, `${fields.join("  ")}\n`);
  } catch {
    // swallow: see header
  }
  process.exit(0);
});
