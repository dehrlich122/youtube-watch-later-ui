// Makes an agent's git worktree ready for the check command (docs/WORKFLOW.md):
//   node scripts/worktree-setup.mjs
// Claude Code copies the gitignored folders named in .worktreeinclude into new worktrees. This checks
// they arrived and copies any that didn't from the main checkout. The folders are listed in
// .claude/workflow.json:
//   "worktree": { "copy": [{ "folder": "node_modules", "marker": "node_modules/.package-lock.json" }],
//                 "lockfile": "package-lock.json" }
// `marker` is a file that shows the folder is complete (default: the folder itself). In the main
// checkout this does nothing.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

let config = {};
try {
  config = JSON.parse(readFileSync(join(root, ".claude", "workflow.json"), "utf8")).worktree || {};
} catch {
  // no config: nothing to copy, only the checks below
}
const needed = (config.copy || []).map((entry) => (typeof entry === "string" ? { folder: entry } : entry));

const commonDir = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: root })
  .toString()
  .trim();
const main = dirname(resolve(commonDir));
if (resolve(main) === resolve(root)) {
  console.log("worktree-setup: this is the main checkout; nothing to do");
  process.exit(0);
}

const copied = [];
for (const { folder, marker = folder } of needed) {
  if (existsSync(join(root, marker))) continue;
  if (!existsSync(join(main, marker))) {
    console.error(`worktree-setup: ${folder} is missing in the main checkout too; install dependencies there first`);
    process.exit(1);
  }
  cpSync(join(main, folder), join(root, folder), { recursive: true });
  copied.push(folder);
}

if (config.lockfile && existsSync(join(main, config.lockfile))) {
  const lock = (dir) => (existsSync(join(dir, config.lockfile)) ? readFileSync(join(dir, config.lockfile), "utf8") : null);
  if (lock(root) !== lock(main)) {
    console.warn(`worktree-setup: ${config.lockfile} differs from the main checkout's; workers must not change dependencies`);
  }
}
console.log(`worktree-setup: ok${copied.length ? ` (copied ${copied.join(", ")} from the main checkout)` : ""}`);
