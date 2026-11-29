// PreToolUse hook: keeps protected folders out of the transcript (docs/WORKFLOW.md, "Protected content").
// Some content must never be printed in a session: held-out answers, reference solutions, private
// fixtures, anything the owner must not see by accident or an agent must not learn from. The folders
// are listed in .claude/workflow.json:
//   "protected": [
//     { "path": "answers", "why": "the held-out answers", "instead": "check them by outcome: npm test" },
//     { "path": "fixtures/private", "allow": ["fixtures/private/index.yaml"] },   // one listing stays readable
//     { "path": "scripts/gen_*.py", "subagentsOnly": true },                      // the orchestrator may read these
//     { "path": "generated", "allowWrite": true }                                 // may be written, never read
//   ],
//   "protectedExtensions": ["py", "yaml", "yml"]   // what those folders hold
// With no "protected" entries the guard lets everything through. It is a backstop for the rules in
// CLAUDE.md, not a seal: it denies the common ways of reading those files (file tools, content Grep,
// shell commands that print, patches). Tests and scripts still read them; they just never print them.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { loadConfig, withDefaults } from "./workflow-config.mjs";

/** Absolute, lower-case, forward-slash form of a path. */
function normalize(path, base) {
  let p = String(path).replace(/\\/g, "/");
  if (!/^[a-z]:\//i.test(p) && !p.startsWith("/")) p = `${String(base || "").replace(/\\/g, "/")}/${p}`;
  return p.toLowerCase().replace(/\/(\.\/)+/g, "/").replace(/\/+/g, "/").replace(/\/\.?$/, "");
}

/**
 * Where a path sits in the repo (the main checkout or any worktree under .claude/worktrees):
 * its repo-relative path, or "" for a repo root, or null when it's outside. `above` is true
 * when the path is a repo root's parent, so a search from there reaches the whole repo.
 */
function locate(path, cwd, projectDir) {
  const p = normalize(path || cwd || projectDir, cwd || projectDir);
  const root = normalize(projectDir || cwd || "", "");
  const worktree = p.match(/\/\.claude\/worktrees\/[^/]+(?:\/(.*))?$/);
  let rel = null;
  if (worktree) rel = worktree[1] ?? "";
  else if (p === root) rel = "";
  else if (p.startsWith(`${root}/`)) rel = p.slice(root.length + 1);
  const above = root === p || root.startsWith(`${p}/`) || rel === ".claude" || rel === ".claude/worktrees";
  return { rel, above };
}

const escape = (text) => text.replace(/[.+?^${}()|[\]\\]/g, "\\$&");

/** One "protected" entry, ready to match repo-relative paths and shell commands. */
function compile(entry) {
  const path = String(entry.path || "").replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "").toLowerCase();
  const parts = path.split("/").map(escape);
  const inPath = parts.map((part) => part.replace(/\*/g, "[^/]*")).join("/");
  const inCommand = parts.map((part) => part.replace(/\*/g, String.raw`[^/\\\s"']*`)).join(String.raw`[/\\]`);
  return {
    path,
    label: path.includes("*") || /\.[a-z0-9]+$/.test(path) ? path : `${path}/`,
    isFolder: !path.includes("*"),
    subagentsOnly: Boolean(entry.subagentsOnly),
    allowWrite: Boolean(entry.allowWrite),
    why: entry.why ? ` It holds ${entry.why}.` : "",
    instead: entry.instead ? ` Instead: ${entry.instead}.` : "",
    allow: new Set((entry.allow || []).map((a) => String(a).replace(/\\/g, "/").toLowerCase())),
    matches: new RegExp(`^${inPath}(?:/|$)`),
    mention: new RegExp(String.raw`(?:^|[\s"'=:/\\(])(${inCommand})(?=[/\\\s"')]|$)`, "gi"),
  };
}

const compileAll = (config) => (config.protected || []).filter((entry) => entry?.path).map(compile);

/** The protected entry a repo-relative path falls in, or null. */
function area(rel, isSubagent, entries) {
  if (rel == null) return null;
  for (const entry of entries) {
    if (entry.subagentsOnly && !isSubagent) continue;
    if (entry.matches.test(rel) && !entry.allow.has(rel)) return entry;
  }
  return null;
}

/** True when a shell command names something inside the entry that is not on its allow list. */
function mentions(entry, command) {
  for (const match of command.matchAll(entry.mention)) {
    const from = match.index + match[0].length - match[1].length;
    const token = command.slice(from).match(/^[^\s"')|;&]*/)[0].replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
    if (!entry.allow.has(token)) return true;
  }
  return false;
}

// Shell words that print a file (not counting git's own subcommands, handled below).
const READERS =
  /(?:^|[\s;|&(`$])(?<!\bgit\s)(?:cat|type|more|less|head|tail|bat|nl|sed|awk|grep|egrep|fgrep|rg|findstr|select-string|sls|get-content|gc|format-hex|od|xxd|hexdump|strings|cut|base64|tee|diff)(?=[\s;|&)]|$)/i;
const GIT_READERS = /\bgit\b[^;|&]*\s(?:show|blame|cat-file|grep)\b/i;
const INLINE_CODE = /(?:^|[\s;|&(])(?:python3?|py|node|deno|perl|ruby|pwsh|powershell)(?:\.exe)?\s+(?:-c|-e|--eval|-command)\b/i;
// Commands that print patches: a diff can carry a protected file.
const PATCH =
  /\bgit\b[^;|&]*\s(?:diff|show|whatchanged|format-patch|range-diff)\b|\bgit\b[^;|&]*\slog\b[^;|&]*\s(?:-p|--patch|-u)\b|\bgit\b[^;|&]*\sstash\s+show\b[^;|&]*\s(?:-p|--patch)\b|\bgh\s+pr\s+diff\b/i;
const STAT = /\s(?:--stat|--shortstat|--numstat|--name-only|--name-status|--summary|--dirstat|-s|--no-patch)\b/;
const PATCH_FLAG = /\s(?:-p|--patch|-u)\b/;

const statOnly = (command) => STAT.test(command) && !PATCH_FLAG.test(command);
const unquote = (s) => s.replace(/^["']|["']$/g, "");

/** True when a patch command's pathspecs leave out every protected folder. */
function patchIsScoped(command, folders) {
  if (statOnly(command)) return true;
  if (/\bgh\s+pr\s+diff\b/i.test(command)) return /\s--name-only\b/.test(command);
  const show = command.match(/\bgit\s+show\s+(.+)$/i);
  if (show) {
    const args = show[1].split(/\s+/).map(unquote).filter((a) => a && !a.startsWith("-"));
    if (args.length > 0 && args.every((a) => /^[^:\s]+:[^:\s]/.test(a))) return true; // rev:path blobs
  }
  const dash = command.match(/\s--\s+(.*)$/);
  if (!dash) return false;
  const specs = dash[1].split(/\s+/).map(unquote).filter(Boolean);
  const excluded = (dir) => specs.some((s) => new RegExp(`^:(?:!|\\^|\\(exclude\\))/?${escape(dir)}(?:/|$)`, "i").test(s));
  const included = specs.filter((s) => !s.startsWith(":")).map((s) => s.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "").toLowerCase());
  const broad = included.some((s) => /^(?:\.|\*|)$/.test(s)) || specs.some((s) => /^:\/\*?$/.test(s));
  if (broad) return folders.every(excluded);
  // A named path must not be a protected folder, sit inside one, or contain one that isn't excluded.
  return included.length > 0 && included.every((s) =>
    folders.every((dir) => s !== dir && !s.startsWith(`${dir}/`) && (!dir.startsWith(`${s}/`) || excluded(dir))));
}

const deny = (reason) => ({ decision: "deny", reason: `[path-guard] ${reason}` });

/** The guard's decision for one PreToolUse event, or null to let it through. */
export function verdict(input, projectDir = process.env.CLAUDE_PROJECT_DIR, config = withDefaults()) {
  const entries = compileAll(config);
  if (entries.length === 0) return null;
  const tool = input.tool_name;
  const args = input.tool_input || {};
  const isSubagent = Boolean(input.agent_id);
  const base = projectDir || input.cwd;
  const active = entries.filter((entry) => isSubagent || !entry.subagentsOnly);
  const folders = active.filter((entry) => entry.isFolder).map((entry) => entry.path);
  const excludes = `-- . ${folders.map((dir) => `':!${dir}'`).join(" ")}`;

  if (tool === "Read" || tool === "Edit" || tool === "Write" || tool === "NotebookEdit") {
    const hit = area(locate(args.file_path || args.notebook_path, input.cwd, base).rel, isSubagent, entries);
    if (!hit) return null;
    if (tool !== "Read" && hit.allowWrite) return null;
    if (tool === "Read") return deny(`${hit.label} is protected and is never read into a session.${hit.why}${hit.instead}`);
    return deny(`${hit.label} is protected: the tool call itself would put its content in the transcript.` +
      `${hit.why}${hit.instead}`);
  }

  if (tool === "Grep") {
    if ((args.output_mode || "files_with_matches") !== "content") return null; // names and counts are fine
    const { rel, above } = locate(args.path, input.cwd, base);
    const hit = area(rel, isSubagent, entries);
    if (hit) return deny(`A content Grep inside ${hit.label} prints protected content. Use files_with_matches or count.`);
    const covers = above || rel === "" || (rel != null && active.some((entry) => entry.path.startsWith(`${rel}/`)));
    if (covers) {
      const filter = `${args.glob || ""} ${args.type || ""}`.toLowerCase().trim();
      const named = filter.replace(/[*{},./\s]/g, "");
      const extensions = (config.protectedExtensions || []).map((e) => escape(String(e).toLowerCase().replace(/^\./, "")));
      const names = active.map((entry) => escape(entry.path.split("/").pop().replace(/\*/g, "")));
      const blocked = new RegExp([...extensions, ...names].filter(Boolean).join("|") || "$^");
      if (!filter || blocked.test(filter) || !/[a-z]/.test(named)) {
        return deny(`A content Grep from here can print lines from ${active.map((entry) => entry.label).join(", ")}. ` +
          "Give a narrower path, or a glob/type that leaves those files out.");
      }
    }
    return null;
  }

  if (tool === "Bash" || tool === "PowerShell") {
    const command = String(args.command || "");
    const reads = READERS.test(command) || INLINE_CODE.test(command) || (GIT_READERS.test(command) && !statOnly(command));
    if (reads) {
      for (const entry of active) {
        if (mentions(entry, command)) {
          return deny(`That command would print from ${entry.label}.${entry.why}` +
            `${entry.instead || " List names, count lines or hash files instead."}`);
        }
      }
    }
    if (folders.length > 0 && PATCH.test(command) && !patchIsScoped(command, folders)) {
      return deny("A patch (git diff/show/log -p, gh pr diff) can carry protected content. " +
        `Add --stat, name the paths you need, or exclude the folders: \`git diff main...HEAD ${excludes}\`.`);
    }
  }
  return null;
}

function main() {
  let input;
  try {
    input = JSON.parse(readFileSync(0, "utf8"));
  } catch {
    return; // not an event we understand: let it through
  }
  const projectDir = process.env.CLAUDE_PROJECT_DIR || input.cwd;
  const result = verdict(input, projectDir, loadConfig(projectDir));
  if (!result) return;
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: result.decision,
      permissionDecisionReason: result.reason,
    },
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`path-guard failed: ${error?.message ?? error}\n`);
  }
}
