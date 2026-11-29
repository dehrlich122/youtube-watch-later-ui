// The few project facts the workflow hooks need, read from .claude/workflow.json
// (docs/WORKFLOW.md, "Guards and tools"). A missing or broken file means the defaults.
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const DEFAULTS = {
  project: "this project",
  owner: "owner", // the word for the person who decides: "the owner", "the designer", "the client"
  check: "npm run check", // the one command that says whether a change is good
  // Context sizes in tokens. They assume a model with a 1M window: lower them all for a smaller one.
  limits: { handoff: 250_000, stop: 290_000, ceiling: 300_000, worker: 150_000, step: 10_000 },
  protected: [], // folders no session may read or print (path-guard.mjs)
  protectedExtensions: [], // the file types those folders hold: a whole-repo content Grep must leave them out
};

export function withDefaults(raw = {}) {
  return { ...DEFAULTS, ...raw, limits: { ...DEFAULTS.limits, ...(raw?.limits || {}) } };
}

export function loadConfig(projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd()) {
  try {
    return withDefaults(JSON.parse(readFileSync(join(projectDir, ".claude", "workflow.json"), "utf8")));
  } catch {
    return withDefaults();
  }
}
