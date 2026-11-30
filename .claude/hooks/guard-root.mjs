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
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

const DEFAULTS = {
  mode: "ask", // "ask" = pause for review, "deny" = refuse
  protectRootFiles: true, // any file directly in the project root
  protectedDirs: [".git", ".github", ".claude", ".vscode"],
  allow: [], // root-level names or folder-relative paths that need no review, e.g. ["README.md"]
  protect: [], // extra paths to protect, relative to the root
  allowOutsideProject: false,
  allowOutsidePaths: [join(tmpdir(), "claude")], // absolute folders outside the project that need no review (the agents' scratchpad)
};
const WIN = process.platform === "win32";
const norm = (p) => (WIN ? p.toLowerCase() : p);
// Git Bash writes C:\Users\x as /c/Users/x.
const gitBashDrive = (t) => (WIN ? t.replace(/^\/([a-zA-Z])(\/|$)/, (_m, d, s) => `${d.toUpperCase()}:${s || "/"}`) : t);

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
// True if the absolute, already-resolved path `abs` is strictly inside one of cfg.allowOutsidePaths.
// The folder itself is not: deleting or replacing it would take every scratchpad in it along.
function inAllowedOutside(abs, cfg) {
  const dirs = Array.isArray(cfg.allowOutsidePaths) ? cfg.allowOutsidePaths : [];
  return dirs.some((dir) => {
    if (typeof dir !== "string") return false;
    const d = gitBashDrive(dir.trim());
    if (!d || !isAbsolute(d)) return false;
    const rel = relative(norm(resolve(d)), norm(abs));
    return rel !== "" && !(rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel));
  });
}

// Returns a reason string if touching `target` needs review, else null. `del` is true when the
// operation deletes, moves or discards the file: an "allow"ed file may be edited freely but is
// still held for those. `base` is the folder a relative path is resolved against, or null when a
// command has left it unknown (popd, cd -, cd $x): then every relative path is held. A relative
// path is never exempted as outside-project scratch space, only one written out in full.
function classify(target, base, root, cfg, del = false) {
  let t = target.trim();
  if (!t) return null;
  t = gitBashDrive(t);
  if (/^~|^\$|^%|`|\$\(/.test(t)) return `"${target}" uses a home folder or variable, so where it points can't be checked`;

  const globby = /[*?[\]{}]/.test(t);
  // A wildcard can match anything in its folder, so judge the folder the wildcard sits in.
  let concrete = t;
  if (globby) {
    const prefix = t.slice(0, t.search(/[*?[\]{}]/));
    const lastSep = prefix.search(/[\\/][^\\/]*$/);
    concrete = lastSep === -1 ? "." : prefix.slice(0, lastSep + 1);
  }
  const written = isAbsolute(concrete);
  if (!written && base === null) return `"${target}" is a relative path and the working directory is not known`;
  const abs = resolve(written ? concrete : join(base, concrete));
  const rel = relative(root, abs);

  if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    return cfg.allowOutsideProject || (written && inAllowedOutside(abs, cfg)) ? null : `"${target}" is outside the project folder`;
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
  if (!del && cfg.allow.some((a) => norm(a) === norm(relPosix))) return null;
  if (parts[0] === ".claude" && parts[1] === "logs") return null; // the activity log is meant to change
  if (cfg.protectedDirs.some((d) => norm(d) === norm(parts[0]))) return `"${target}" is inside protected folder ${parts[0]}/`;
  if (cfg.protect.some((p) => norm(relPosix) === norm(p) || norm(relPosix).startsWith(`${norm(p)}/`))) {
    return `"${target}" is on the protected list`;
  }
  if (cfg.protectRootFiles && parts.length === 1 && !globby) return `"${target}" is directly in the project root`;
  return null;
}

// ── Bash parsing (deliberately simple) ────────────────────────────────────────────────────────
// A command's name, the way the rules below match it: no folder, no .exe, lower case.
const baseName = (t) => t.replace(/^.*[\\/]/, "").replace(/\.exe$/i, "").toLowerCase();
// Programs that run what they are given. A heredoc fed to one of these is code, not data.
const INTERPRETERS = new Set(["bash", "sh", "zsh", "dash", "ksh", "ash", "fish", "csh", "tcsh", "pwsh", "powershell", "cmd", "python", "python3", "py", "node", "nodejs", "deno", "bun", "perl", "ruby", "php", "xargs", "eval", "exec", "source", "."]);
const isInterpreter = (token) => {
  const n = baseName(token);
  return INTERPRETERS.has(n) || /^python[\d.]*$/.test(n);
};

// Splits into [tokens...] per command, honouring quotes, on ; && || | & and newlines. Heredoc bodies
// (<<EOF ... EOF) are data, not commands, so they are skipped; the line that opens one is still parsed.
// A body is parsed as commands, not skipped, when anything on its opening line runs it (bash <<EOF,
// cat <<EOF | sh), when its closing line never comes, and where `<<` may not be a heredoc at all
// (inside (( )), after a #, after a backslash). `bash` is false for PowerShell, which has no
// heredocs and no backslash escapes. `notes` holds findings from the parse itself.
function parseSegments(cmd, bash = true) {
  const segments = [];
  const notes = [];
  const pending = []; // heredocs opened on this line; their bodies start after its newline
  let lineStart = 0; // index in `segments` of the first command on the current line
  let arith = 0; // how deep inside (( )) we are: there << is a shift
  let comment = false; // a word started with # earlier on this line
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
      if (c === "\n") {
        comment = false;
        if (pending.length) {
          // The opening line is complete: a heredoc fed to an interpreter is parsed as commands.
          if (segments.slice(lineStart).some((seg) => seg.some(isInterpreter))) pending.length = 0;
          else i = skipHeredocBodies(cmd, i + 1, pending, notes) - 1;
        }
        lineStart = segments.length;
      }
    } else if (c === "\\" && bash) {
      const eol = cmd[i + 1] === "\r" && cmd[i + 2] === "\n" ? 2 : cmd[i + 1] === "\n" ? 1 : 0;
      if (eol && !comment) i += eol; // line continuation: the next line is part of this one
      else if (cmd[i + 1] === "\\" || cmd[i + 1] === "<") {
        cur += c + cmd[++i]; // an escaped backslash or <, so neither ends a continuation nor opens a heredoc
        started = true;
      } else {
        cur += c;
        started = true;
      }
    } else if (c === "#" && !started) {
      comment = true;
      cur += c;
      started = true;
    } else if (c === "(" && cmd[i + 1] === "(") {
      arith++;
      cur += "((";
      started = true;
      i++;
    } else if (c === ")" && cmd[i + 1] === ")" && arith > 0) {
      arith--;
      cur += "))";
      started = true;
      i++;
    } else if (c === "<" && cmd[i + 1] === "<" && cmd[i + 2] === "<") {
      pushTok(); // a here-string (<<< word): all three characters, and no heredoc
      i += 2;
    } else if (c === "<" && cmd[i + 1] === "<" && bash && arith === 0 && !comment) {
      pushTok();
      let j = i + 2;
      const stripTabs = cmd[j] === "-";
      if (stripTabs) j++;
      while (cmd[j] === " " || cmd[j] === "\t") j++;
      let word = "";
      let quoted = false;
      while (j < cmd.length && !/[\s;&|<>()]/.test(cmd[j])) {
        const ch = cmd[j];
        if (ch === "'" || ch === '"') {
          quoted = true;
          const end = cmd.indexOf(ch, j + 1);
          word += cmd.slice(j + 1, end === -1 ? cmd.length : end);
          j = end === -1 ? cmd.length : end + 1;
        } else if (ch === "\\") {
          const eol = cmd[j + 1] === "\r" && cmd[j + 2] === "\n" ? 3 : cmd[j + 1] === "\n" ? 2 : 0;
          if (eol) j += eol;
          else {
            quoted = true;
            word += cmd[j + 1] ?? "";
            j += 2;
          }
        } else {
          word += ch;
          j++;
        }
      }
      if (word) pending.push({ word, stripTabs, quoted });
      i = j - 1;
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
  return { segments, notes };
}

// Returns the index just after the bodies of the `pending` heredocs that start at `from`. An unquoted
// delimiter lets the shell run $(...) and backticks in the body, so that is reported, not skipped.
// If a closing line never comes, nothing is skipped from there: the index returned is where that
// body would have started, so the rest of the command is parsed normally.
function skipHeredocBodies(cmd, from, pending, notes) {
  let j = from;
  for (const { word, stripTabs, quoted } of pending.splice(0)) {
    const start = j;
    let closed = false;
    while (j < cmd.length) {
      let end = cmd.indexOf("\n", j);
      if (end === -1) end = cmd.length;
      const line = cmd.slice(j, end).replace(/\r$/, "");
      j = end + 1;
      if ((stripTabs ? line.replace(/^\t+/, "") : line) === word) {
        closed = true;
        break;
      }
    }
    if (!closed) return start;
    if (!quoted && /\$\(|`/.test(cmd.slice(start, j))) notes.push(`heredoc <<${word} is unquoted and its body runs a command substitution`);
  }
  return j;
}

const DELETE_OR_MOVE = new Set(["rm", "rmdir", "unlink", "shred", "del", "erase", "rd", "remove-item", "ri", "mv", "move", "ren", "rename", "move-item", "mi", "truncate"]);
const COPY_LIKE = new Set(["cp", "copy", "xcopy", "robocopy", "copy-item", "ci", "install", "ln"]);
const WRITE_FILES = new Set(["tee", "touch", "chmod", "chown", "set-content", "add-content", "out-file", "new-item", "ni", "clear-content"]);
const CHANGE_DIR = new Set(["cd", "chdir", "set-location", "sl", "pushd", "push-location"]);
const POP_DIR = new Set(["popd", "pop-location"]);

function bashFindings(command, root, startCwd, cfg, bash = true) {
  const findings = [];
  let cwd = startCwd; // null once a command has left it unknown
  const check = (path, why, del = false) => {
    const reason = classify(path, cwd, root, cfg, del);
    if (reason) findings.push(`${why}: ${reason}`);
  };
  // `git checkout <name>` is a branch unless the name is, or looks like, a file.
  const looksLikePath = (a) =>
    (cwd !== null && existsSync(resolve(cwd, a))) ||
    (/^[A-Z.]/.test(a) && !/^(FETCH_|ORIG_|MERGE_)?HEAD\b/.test(a)) ||
    /\.[A-Za-z][A-Za-z0-9]*$/.test(a);
  const { segments, notes } = parseSegments(command, bash);
  findings.push(...notes);
  for (let tokens of segments) {
    while (tokens.length && (/^\w+=/.test(tokens[0]) || ["sudo", "command", "env", "nohup", "time"].includes(tokens[0]))) tokens = tokens.slice(1);
    if (!tokens.length) continue;
    const name = baseName(tokens[0]);
    const args = tokens.slice(1);
    const nonFlags = args.filter((a) => !(a.startsWith("-") && a.length > 1) && !/^\d?>+$/.test(a) && a !== "&");

    if (POP_DIR.has(name)) {
      cwd = null; // where it returns to is not tracked
      continue;
    }
    if (CHANGE_DIR.has(name)) {
      const target = gitBashDrive(nonFlags[0] ?? "");
      if (!target || target === "-" || /^~|[$%`]/.test(target)) cwd = null; // bare cd, cd -, or a target the shell expands
      else if (isAbsolute(target)) cwd = resolve(target);
      else if (cwd !== null) cwd = resolve(join(cwd, target));
      continue;
    }
    // Redirects write files: `> file`, `>> file`.
    for (let i = 0; i < tokens.length - 1; i++) {
      if (/^\d?>+$/.test(tokens[i]) && !/^(\/dev\/null|nul|\$null)$/i.test(tokens[i + 1])) check(tokens[i + 1], `redirect "${tokens[i]}"`);
    }
    if (DELETE_OR_MOVE.has(name)) nonFlags.forEach((a) => check(a, `${name} would delete or move`, true));
    else if (COPY_LIKE.has(name)) {
      if (nonFlags.length) check(nonFlags[nonFlags.length - 1], `${name} would overwrite`);
    } else if (WRITE_FILES.has(name)) nonFlags.forEach((a) => check(a, `${name} would change`));
    else if ((name === "sed" || name === "perl") && args.some((a) => /^-[a-z]*i/.test(a))) {
      nonFlags.slice(1).forEach((a) => check(a, `${name} -i edits in place`));
    } else if (name === "find" && args.some((a) => a === "-delete" || a === "-exec")) {
      const starts = args.slice(0, args.findIndex((a) => a.startsWith("-") || a === "(" || a === "!"));
      (starts.length ? starts : ["."]).forEach((a) => check(a, "find with -delete/-exec", true));
    } else if (name === "git") {
      const sub = args.find((a) => !a.startsWith("-")) ?? "";
      const rest = args.slice(args.indexOf(sub) + 1);
      const reaches = () => rest.filter((a) => !a.startsWith("-")).forEach((a) => check(a, `git ${sub}`, true));
      if (sub === "clean") findings.push("git clean deletes untracked files");
      else if (sub === "reset" && rest.includes("--hard")) findings.push("git reset --hard discards all uncommitted changes");
      else if (sub === "rm" || sub === "mv") reaches();
      else if (sub === "checkout" || sub === "restore") {
        if (rest.some((a) => a === "." || a === ":/" || a === "--")) {
          const paths = rest.filter((a) => !a.startsWith("-"));
          if (paths.includes(".")) findings.push(`git ${sub} . discards uncommitted changes across the project`);
          else paths.forEach((a) => check(a, `git ${sub} -- discards changes`, true));
        } else if (sub === "checkout" && !rest.some((a) => /^-[^-]*[bB]/.test(a) || a === "--orphan")) {
          // `git checkout <tree> <path>` and `git checkout <path>` have no `--`, but they overwrite the
          // file all the same. After the first name, everything is a path; the first may be a branch.
          rest
            .filter((a) => !a.startsWith("-"))
            .forEach((a, i) => {
              if (i > 0 || looksLikePath(a)) check(a, "git checkout discards changes", true);
            });
        }
      }
      // `git restore <path>` has no `--` to look for, but it discards the file's changes all the same
      // (unless it only unstages).
      if (sub === "restore" && !(rest.includes("--staged") && !rest.some((a) => a === "--worktree" || a === "-W"))) {
        rest.filter((a) => !a.startsWith("-") && a !== ".").forEach((a) => check(a, "git restore discards changes", true));
      }
    } else if (["remove-item", "ri"].includes(name)) nonFlags.forEach((a) => check(a, "Remove-Item", true));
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
      findings = bashFindings(String(input.command ?? ""), root, cwd, cfg, p.tool_name === "Bash");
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
