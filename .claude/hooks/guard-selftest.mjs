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

function decide(tool_name, tool_input, cwd = root) {
  const payload = JSON.stringify({ hook_event_name: "PreToolUse", tool_name, tool_input, cwd });
  const run = spawnSync(process.execPath, [guard], { input: payload, encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: root } });
  if (run.status !== 0) return `crash(${run.status})`;
  return run.stdout ? JSON.parse(run.stdout).hookSpecificOutput.permissionDecision : "allow";
}

const f = (name) => join(root, name);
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
];

let failed = 0;
for (const [label, tool, input, expected] of cases) {
  const got = decide(tool, input);
  const ok = got === expected;
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}  (expected ${expected}, got ${got})`);
}
rmSync(root, { recursive: true, force: true });
const using = configAllow.length || existsSync(realConfigPath) ? "project config" : "default config";
console.log(`\nguard self-test (${using}): ${cases.length - failed}/${cases.length} passed`);
process.exit(failed ? 1 : 0);
