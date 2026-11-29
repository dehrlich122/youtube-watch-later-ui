#!/usr/bin/env node
// Self-test for guard-root.mjs. Usage: node guard-selftest.mjs [path/to/guard-root.mjs]
// Runs the guard against a throwaway project and prints PASS/FAIL per case. Exit code 1 on any failure.
// If the current folder has .claude/guard.json, that config is used, so the test covers the project's
// real settings (its "allow" list and "mode"), not only the defaults.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const guard = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), "guard-root.mjs"));
const root = mkdtempSync(join(tmpdir(), "guard-test-"));

let configAllow = [];
let held = "ask"; // what "needs review" means under the project's mode
const realConfigPath = join(process.cwd(), ".claude", "guard.json");
if (existsSync(realConfigPath)) {
  const real = JSON.parse(readFileSync(realConfigPath, "utf8"));
  configAllow = real.allow ?? [];
  if (real.mode === "deny") held = "deny";
  mkdirSync(join(root, ".claude"), { recursive: true });
  writeFileSync(join(root, ".claude", "guard.json"), JSON.stringify(real));
}

// A second project with a fixed allow list of its own, so the allow-list cases do not depend on the real one.
const root2 = mkdtempSync(join(tmpdir(), "guard-test-"));
mkdirSync(join(root2, ".claude"), { recursive: true });
writeFileSync(join(root2, ".claude", "guard.json"), JSON.stringify({ mode: "ask", allow: ["notes.md"] }));

function decide(tool_name, tool_input, proj = root) {
  const payload = JSON.stringify({ hook_event_name: "PreToolUse", tool_name, tool_input, cwd: proj });
  const run = spawnSync(process.execPath, [guard], { input: payload, encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: proj } });
  if (run.status !== 0) return `crash(${run.status})`;
  return run.stdout ? JSON.parse(run.stdout).hookSpecificOutput.permissionDecision : "allow";
}

const f = (name) => join(root, name);
// The folder agents use for scratch files, in the forms a command may spell it.
const scratch = join(tmpdir(), "claude", "x", "scratchpad");
const fwd = (p) => p.replaceAll("\\", "/");
const gitBash = (p) => fwd(p).replace(/^([A-Za-z]):/, (_m, d) => `/${d.toLowerCase()}`);
const heredoc = (target, open, body, after = "") => `cat > ${target} <<${open}\n${body}\nEOF\n${after}`;
const BODY = "a > b\nrm -rf /\nx > v";
// A root file the project's config allows is expected to pass; anything else is held for review.
const rootFile = (name) => (configAllow.includes(name) ? "allow" : held);
const cases = [
  // [description, tool, input, expected]
  ["edit a root file", "Edit", { file_path: f("package.json") }, rootFile("package.json")],
  ["create a new root file", "Write", { file_path: f("Makefile") }, rootFile("Makefile")],
  ["edit a file in src/", "Edit", { file_path: f("src/app.ts") }, "allow"],
  ["edit nested file named like a root file", "Edit", { file_path: f("src/package.json") }, "allow"],
  ["edit .claude/settings.json", "Edit", { file_path: f(".claude/settings.json") }, held],
  ["edit .claude/guard.json (the guard protects itself)", "Edit", { file_path: f(".claude/guard.json") }, held],
  ["write the activity log", "Write", { file_path: f(".claude/logs/activity.log") }, "allow"],
  ["edit a file outside the project", "Write", { file_path: join(tmpdir(), "elsewhere.txt") }, held],
  ["rm -rf root-level folder", "Bash", { command: "rm -rf node_modules" }, held],
  ["rm a file in src/", "Bash", { command: "rm src/old.ts" }, "allow"],
  ["rm with wildcard at root", "Bash", { command: "rm -rf *" }, held],
  ["rm wildcard inside src/", "Bash", { command: "rm src/*.tmp" }, "allow"],
  ["cd into src then rm *", "Bash", { command: "cd src && rm -f *.tmp" }, "allow"],
  ["rm the root itself", "Bash", { command: `rm -rf ${root}` }, held],
  ["rm via variable", "Bash", { command: "rm -rf $HOME/x" }, held],
  ["mv a root file", "Bash", { command: "mv package.json package.bak" }, held],
  ["redirect overwrite of root file", "Bash", { command: "echo hi > Makefile" }, rootFile("Makefile")],
  ["redirect to /dev/null", "Bash", { command: "npm test > /dev/null" }, "allow"],
  ["sed -i on root file", "Bash", { command: "sed -i 's/a/b/' tsconfig.json" }, rootFile("tsconfig.json")],
  ["git clean", "Bash", { command: "git clean -fdx" }, held],
  ["git reset --hard", "Bash", { command: "git reset --hard HEAD~1" }, held],
  ["git checkout .", "Bash", { command: "git checkout ." }, held],
  ["chained: harmless then rm root file", "Bash", { command: "npm run check && rm LICENSE" }, rootFile("LICENSE")],
  ["PowerShell Remove-Item root file", "PowerShell", { command: "Remove-Item -Force .\\Makefile" }, rootFile("Makefile")],
  ["plain npm run check", "Bash", { command: "npm run check" }, "allow"],
  ["git status / diff", "Bash", { command: "git status && git diff" }, "allow"],
  ["read-only tool is ignored", "Read", { file_path: f("package.json") }, "allow"],
  // Everything the project's config says is allowed must really be allowed.
  ...configAllow.map((name) => [`config allows ${name}`, "Edit", { file_path: f(name) }, "allow"]),

  // The scratchpad under the temp folder needs no review; nothing else outside the project is relaxed.
  ["redirect into the scratchpad", "Bash", { command: `npm run check > ${scratch}/check.log` }, "allow"],
  ["redirect into the scratchpad, backslashes", "Bash", { command: `echo hi > ${scratch}\\check.log` }, "allow"],
  ["write tool into the scratchpad", "Write", { file_path: join(scratch, "a.txt") }, "allow"],
  ["rm and cp inside the scratchpad", "Bash", { command: `rm ${fwd(scratch)}/old.log && cp src/a.ts ${fwd(scratch)}/` }, "allow"],
  ["sibling folder sharing the scratchpad prefix", "Write", { file_path: join(tmpdir(), "claude-other", "a.txt") }, held],
  ["dot-dot climbing out of the scratchpad (Write)", "Write", { file_path: `${tmpdir()}/claude/x/../../elsewhere.txt` }, held],
  ["dot-dot climbing out of the scratchpad (redirect)", "Bash", { command: `echo hi > ${fwd(tmpdir())}/claude/../elsewhere.txt` }, held],
  ["rm outside the scratchpad", "Bash", { command: `rm ${fwd(tmpdir())}/elsewhere.txt` }, held],
  ...(process.platform === "win32"
    ? [
        ["scratchpad in Git Bash form", "Bash", { command: `echo hi > ${gitBash(scratch)}/c.log` }, "allow"],
        ["scratchpad in other letter case", "Bash", { command: `echo hi > ${fwd(scratch).toUpperCase()}/c.log` }, "allow"],
        ["Git Bash form of a path outside the scratchpad", "Bash", { command: `echo hi > ${gitBash(tmpdir())}/elsewhere.txt` }, held],
      ]
    : []),

  // Heredoc bodies are data; the opening line and whatever follows the closing line still count.
  ["heredoc body with > and rm lines, written to src/", "Bash", { command: heredoc("src/n.md", "'EOF'", BODY) }, "allow"],
  ["heredoc, double-quoted delimiter", "Bash", { command: heredoc("src/n.md", '"EOF"', BODY) }, "allow"],
  ["heredoc, <<- with tab-indented closing line", "Bash", { command: `cat > src/n.md <<-EOF\n\tx > y\n\tEOF\n` }, "allow"],
  ["heredoc written to a new root file", "Bash", { command: heredoc("Makefile", "'EOF'", BODY) }, rootFile("Makefile")],
  ["rm of a root file after the heredoc", "Bash", { command: heredoc("src/n.md", "'EOF'", BODY, "rm LICENSE") }, rootFile("LICENSE")],
  ["redirect to a root file after the heredoc", "Bash", { command: heredoc("src/n.md", "'EOF'", BODY, "echo x > Makefile") }, rootFile("Makefile")],
  ["unquoted heredoc whose body runs a command", "Bash", { command: heredoc("src/n.md", "EOF", "$(rm -rf src)") }, held],
  ["unquoted heredoc with plain text", "Bash", { command: heredoc("src/n.md", "EOF", BODY) }, "allow"],

  // An allowlisted file may be edited but is still held when deleted, moved or discarded.
  ["allowlisted: Edit", "Edit", { file_path: join(root2, "notes.md") }, "allow", root2],
  ["allowlisted: Write", "Write", { file_path: join(root2, "notes.md") }, "allow", root2],
  ["allowlisted: redirect", "Bash", { command: "echo x >> notes.md" }, "allow", root2],
  ["allowlisted: sed -i", "Bash", { command: "sed -i 's/a/b/' notes.md" }, "allow", root2],
  ["allowlisted: tee", "Bash", { command: "echo x | tee notes.md" }, "allow", root2],
  ["allowlisted: rm", "Bash", { command: "rm notes.md" }, "ask", root2],
  ["allowlisted: mv away", "Bash", { command: "mv notes.md src/old.md" }, "ask", root2],
  ["allowlisted: mv over it", "Bash", { command: "mv src/new.md notes.md" }, "ask", root2],
  ["allowlisted: PowerShell Remove-Item", "PowerShell", { command: "Remove-Item .\\notes.md" }, "ask", root2],
  ["allowlisted: git rm", "Bash", { command: "git rm notes.md" }, "ask", root2],
  ["allowlisted: git mv", "Bash", { command: "git mv notes.md src/notes.md" }, "ask", root2],
  ["allowlisted: git checkout --", "Bash", { command: "git checkout -- notes.md" }, "ask", root2],
  ["allowlisted: git restore", "Bash", { command: "git restore notes.md" }, "ask", root2],
  ["allowlisted: git restore --staged only unstages", "Bash", { command: "git restore --staged notes.md" }, "allow", root2],
  ["other root file still held beside the allowlist", "Write", { file_path: join(root2, "Makefile") }, "ask", root2],
];

let failed = 0;
for (const [label, tool, input, expected, proj] of cases) {
  const got = decide(tool, input, proj);
  const ok = got === expected;
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}  (expected ${expected}, got ${got})`);
}
rmSync(root, { recursive: true, force: true });
rmSync(root2, { recursive: true, force: true });
const using = configAllow.length || existsSync(realConfigPath) ? "project config" : "default config";
console.log(`\nguard self-test (${using}): ${cases.length - failed}/${cases.length} passed`);
process.exit(failed ? 1 : 0);
