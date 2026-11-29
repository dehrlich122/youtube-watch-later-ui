#!/usr/bin/env node
// Claude Code PreToolUse hook: stop Claude from silently changing or deleting anything at the
// project's root, in protected folders, or outside the project. Instead of running, the action is
// held for the user's review ("ask") or refused ("deny"), set in .claude/guard.json.
//
// Why PreToolUse and not Stop: a Stop hook fires after Claude finishes a turn, when the damage is
// done. PreToolUse fires before each edit or command and can pause it.
//
// File tools (Edit/Write/MultiEdit/NotebookEdit) are checked exactly. Bash is checked heuristically
// (rm/mv/cp/sed -i/redirects/git clean...). A determined shell trick can slip through, so treat this
// as a seatbelt alongside the deny rules in settings.json and git, not as a sandbox.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

const DEFAULTS = {
  mode: "ask", // "ask" = pause for review, "deny" = refuse
  protectRootFiles: true, // any file directly in the project root
  protectedDirs: [".git", ".github", ".claude", ".vscode"],
  allow: [], // root-level names or folder-relative paths that need no review, e.g. ["README.md"]
  protect: [], // extra paths to protect, relative to the root
  allowOutsideProject: false,
};
const WIN = process.platform === "win32";
const norm = (p) => (WIN ? p.toLowerCase() : p);

// ── Config ────────────────────────────────────────────────────────────────────────────────────
function loadConfig(root) {
  try {
    const file = join(root, ".claude", "guard.json");
    if (existsSync(file)) return { ...DEFAULTS, ...JSON.parse(readFileSync(file, "utf8")) };
  } catch {
    // A broken config falls back to the strict defaults.
  }
  return DEFAULTS;
}

// ── Path classification ───────────────────────────────────────────────────────────────────────
// Returns a reason string if touching `target` needs review, else null.
function classify(target, base, root, cfg) {
  let t = target.trim();
  if (!t) return null;
  if (WIN) t = t.replace(/^\/([a-zA-Z])(\/|$)/, (_m, d, s) => `${d.toUpperCase()}:${s || "/"}`);
  if (/^~|^\$|^%|`|\$\(/.test(t)) return `"${target}" uses a home folder or variable, so where it points can't be checked`;

  const globby = /[*?[\]{}]/.test(t);
  // A wildcard can match anything in its folder, so judge the folder the wildcard sits in.
  let concrete = t;
  if (globby) {
    const prefix = t.slice(0, t.search(/[*?[\]{}]/));
    const lastSep = prefix.search(/[\\/][^\\/]*$/);
    concrete = lastSep === -1 ? "." : prefix.slice(0, lastSep + 1);
  }
  const abs = resolve(isAbsolute(concrete) ? concrete : join(base, concrete));
  const rel = relative(root, abs);

  if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    return cfg.allowOutsideProject ? null : `"${target}" is outside the project folder`;
  }
  if (rel === "") return globby ? `"${target}" is a wildcard over the project root` : `"${target}" is the project root itself`;

  let parts = rel.split(sep);
  // Agents' worktrees are full checkouts under .claude/worktrees/<name>/. Judge a path inside one
  // as if that checkout were the project root, so the same rules apply there.
  if (parts[0] === ".claude" && parts[1] === "worktrees") {
    if (parts.length <= 3) return null;
    parts = parts.slice(3);
  }
  const relPosix = parts.join("/");
  if (cfg.allow.some((a) => norm(a) === norm(relPosix))) return null;
  if (parts[0] === ".claude" && parts[1] === "logs") return null; // the activity log is meant to change
  if (cfg.protectedDirs.some((d) => norm(d) === norm(parts[0]))) return `"${target}" is inside protected folder ${parts[0]}/`;
  if (cfg.protect.some((p) => norm(relPosix) === norm(p) || norm(relPosix).startsWith(`${norm(p)}/`))) {
    return `"${target}" is on the protected list`;
  }
  if (cfg.protectRootFiles && parts.length === 1 && !globby) return `"${target}" is directly in the project root`;
  return null;
}

// ── Bash parsing (deliberately simple) ────────────────────────────────────────────────────────
// Splits into [tokens...] per command, honouring quotes, on ; && || | & and newlines.
function parseSegments(cmd) {
  const segments = [];
  let tokens = [];
  let cur = "";
  let started = false;
  let quote = null;
  const pushTok = () => {
    if (started) tokens.push(cur);
    cur = "";
    started = false;
  };
  const pushSeg = () => {
    pushTok();
    if (tokens.length) segments.push(tokens);
    tokens = [];
  };
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (quote) {
      if (c === quote) quote = null;
      else cur += c;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      started = true;
    } else if (/\s/.test(c) && c !== "\n") pushTok();
    else if (c === "\n" || c === ";" || c === "|" || c === "&") {
      pushSeg();
      while (cmd[i + 1] === c && c !== "\n") i++;
    } else if (c === ">") {
      pushTok();
      let op = ">";
      while (cmd[i + 1] === ">") op += cmd[++i];
      tokens.push(op);
    } else {
      cur += c;
      started = true;
    }
  }
  pushSeg();
  return segments;
}

const DELETE_OR_MOVE = new Set(["rm", "rmdir", "unlink", "shred", "del", "erase", "rd", "remove-item", "ri", "mv", "move", "ren", "rename", "move-item", "mi", "truncate"]);
const COPY_LIKE = new Set(["cp", "copy", "xcopy", "robocopy", "copy-item", "ci", "install", "ln"]);
const WRITE_FILES = new Set(["tee", "touch", "chmod", "chown", "set-content", "add-content", "out-file", "new-item", "ni", "clear-content"]);

function bashFindings(command, root, startCwd, cfg) {
  const findings = [];
  let cwd = startCwd;
  const check = (path, why) => {
    const reason = classify(path, cwd, root, cfg);
    if (reason) findings.push(`${why}: ${reason}`);
  };
  for (let tokens of parseSegments(command)) {
    while (tokens.length && (/^\w+=/.test(tokens[0]) || ["sudo", "command", "env", "nohup", "time"].includes(tokens[0]))) tokens = tokens.slice(1);
    if (!tokens.length) continue;
    const name = tokens[0].replace(/^.*[\\/]/, "").replace(/\.exe$/i, "").toLowerCase();
    const args = tokens.slice(1);
    const nonFlags = args.filter((a) => !(a.startsWith("-") && a.length > 1) && !/^\d?>+$/.test(a) && a !== "&");

    if (name === "cd" || name === "set-location" || name === "pushd") {
      if (nonFlags[0]) cwd = resolve(isAbsolute(nonFlags[0]) ? nonFlags[0] : join(cwd, nonFlags[0]));
      continue;
    }
    // Redirects write files: `> file`, `>> file`.
    for (let i = 0; i < tokens.length - 1; i++) {
      if (/^\d?>+$/.test(tokens[i]) && !/^(\/dev\/null|nul|\$null)$/i.test(tokens[i + 1])) check(tokens[i + 1], `redirect "${tokens[i]}"`);
    }
    if (DELETE_OR_MOVE.has(name)) nonFlags.forEach((a) => check(a, `${name} would delete or move`));
    else if (COPY_LIKE.has(name)) {
      if (nonFlags.length) check(nonFlags[nonFlags.length - 1], `${name} would overwrite`);
    } else if (WRITE_FILES.has(name)) nonFlags.forEach((a) => check(a, `${name} would change`));
    else if ((name === "sed" || name === "perl") && args.some((a) => /^-[a-z]*i/.test(a))) {
      nonFlags.slice(1).forEach((a) => check(a, `${name} -i edits in place`));
    } else if (name === "find" && args.some((a) => a === "-delete" || a === "-exec")) {
      const starts = args.slice(0, args.findIndex((a) => a.startsWith("-") || a === "(" || a === "!"));
      (starts.length ? starts : ["."]).forEach((a) => check(a, "find with -delete/-exec"));
    } else if (name === "git") {
      const sub = args.find((a) => !a.startsWith("-")) ?? "";
      const rest = args.slice(args.indexOf(sub) + 1);
      const reaches = () => rest.filter((a) => !a.startsWith("-")).forEach((a) => check(a, `git ${sub}`));
      if (sub === "clean") findings.push("git clean deletes untracked files");
      else if (sub === "reset" && rest.includes("--hard")) findings.push("git reset --hard discards all uncommitted changes");
      else if (sub === "rm" || sub === "mv") reaches();
      else if (sub === "checkout" || sub === "restore") {
        if (rest.some((a) => a === "." || a === ":/" || a === "--")) {
          const paths = rest.filter((a) => !a.startsWith("-"));
          if (paths.includes(".")) findings.push(`git ${sub} . discards uncommitted changes across the project`);
          else paths.forEach((a) => check(a, `git ${sub} -- discards changes`));
        }
      }
    } else if (["remove-item", "ri"].includes(name)) nonFlags.forEach((a) => check(a, "Remove-Item"));
  }
  return findings;
}

// ── Decision and logging ──────────────────────────────────────────────────────────────────────
// The reason goes first and the action is shortened: long absolute paths used to push the reason
// off the end of the line, which defeats the point of logging it.
function logDecision(root, decision, tool, reason, action = "") {
  try {
    const dir = join(root, ".claude", "logs");
    mkdirSync(dir, { recursive: true });
    const flat = (s, n) => String(s).replace(/\s+/g, " ").slice(0, n);
    const shortAction = flat(action.split(root).join("."), 100);
    appendFileSync(
      join(dir, "activity.log"),
      `${new Date().toISOString()}  Guard  ${decision.toUpperCase()}  ${tool}  ${flat(reason, 240)}  [${shortAction}]\n`,
    );
  } catch {
    // logging must never break the guard
  }
}

function respond(decision, reason) {
  process.stdout.write(
    JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: decision, permissionDecisionReason: reason } }),
  );
  process.exit(0);
}

let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => (raw += chunk));
process.stdin.on("end", () => {
  let root = process.cwd();
  try {
    const p = JSON.parse(raw);
    root = resolve(process.env.CLAUDE_PROJECT_DIR || p.cwd || process.cwd());
    const cfg = loadConfig(root);
    const input = p.tool_input ?? {};
    const cwd = resolve(p.cwd || root);
    let findings = [];

    if (["Edit", "Write", "MultiEdit", "NotebookEdit"].includes(p.tool_name)) {
      const file = input.file_path ?? input.notebook_path;
      const reason = file && classify(file, cwd, root, cfg);
      if (reason) findings.push(`${p.tool_name}: ${reason}`);
    } else if (p.tool_name === "Bash" || p.tool_name === "PowerShell") {
      findings = bashFindings(String(input.command ?? ""), root, cwd, cfg);
    }

    if (!findings.length) process.exit(0); // nothing to review: stay out of the way
    const summary = String(input.command ?? input.file_path ?? input.notebook_path ?? "");
    const decision = cfg.mode === "deny" ? "deny" : "ask";
    logDecision(root, decision, p.tool_name, findings.join("; "), summary);
    respond(
      decision,
      `Root-level guard: ${findings.join("; ")}. ` +
        (decision === "ask"
          ? "Review before approving. To stop being asked about a path, add it to \"allow\" in .claude/guard.json."
          : "Blocked by .claude/guard.json (mode: deny). Ask the user to run this themselves or relax the guard."),
    );
  } catch (error) {
    // Fail safe, not silent: if the guard itself breaks, hand the decision to the user.
    logDecision(root, "ask", "guard-error", String(error?.message ?? error));
    // (no action text available here)
    respond("ask", `Root-level guard hit an internal error (${error?.message ?? error}); review this action manually.`);
  }
});
