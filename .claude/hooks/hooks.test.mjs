// Tests for the workflow hooks: `node --test .claude/hooks/hooks.test.mjs` (make it part of the check command).
// Every case uses made-up paths, a made-up config and synthetic transcripts: no test opens a protected file.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { contextTokens, onStop, onToolUse, subagentTranscript } from "./context-guard.mjs";
import { verdict } from "./path-guard.mjs";
import { resumeCard, startContext } from "./session-start.mjs";
import { DEFAULTS, withDefaults } from "./workflow-config.mjs";

const ROOT = "C:\\dev\\some-project";
const WT = `${ROOT}\\.claude\\worktrees\\wp-a`;
const CONFIG = withDefaults({
  protected: [
    { path: "answers", why: "the held-out answers", instead: "check them by outcome" },
    { path: "fixtures/private", allow: ["fixtures/private/index.yaml"] },
    { path: "scripts/gen_*.py", subagentsOnly: true },
    { path: "generated", allowWrite: true },
  ],
  protectedExtensions: ["py", "yaml", "yml"],
});
const run = (tool, tool_input, extra = {}, config = CONFIG) =>
  verdict({ tool_name: tool, tool_input, cwd: ROOT, ...extra }, ROOT, config);
const denied = (...args) => run(...args)?.decision === "deny";
const worker = { agent_id: "a1", cwd: WT };

describe("path guard: files", () => {
  test("with nothing protected, everything passes", () => {
    assert.equal(run("Read", { file_path: `${ROOT}\\answers\\a.py` }, {}, withDefaults()), null);
    assert.equal(run("Bash", { command: "git diff" }, {}, withDefaults()), null);
  });
  test("reading or writing a protected folder is denied, in the main checkout and in worktrees", () => {
    assert.ok(denied("Read", { file_path: `${ROOT}\\answers\\set1\\a.py` }));
    assert.ok(denied("Read", { file_path: `${WT}\\answers\\set1\\a.py` }, worker));
    assert.ok(denied("Read", { file_path: "answers/set2/b.py" }));
    assert.ok(denied("Write", { file_path: `${ROOT}\\answers\\set9\\new.py`, content: "" }));
    assert.match(run("Read", { file_path: "answers/set2/b.py" }).reason, /held-out answers.*check them by outcome/);
  });
  test("a nested protected folder is denied, except what its allow list names", () => {
    assert.ok(denied("Read", { file_path: `${ROOT}\\fixtures\\private\\one.yaml` }));
    assert.ok(denied("Edit", { file_path: `${ROOT}\\fixtures\\private\\deep\\two.yaml` }));
    assert.equal(run("Read", { file_path: `${ROOT}\\fixtures\\private\\index.yaml` }), null);
    assert.equal(run("Read", { file_path: `${ROOT}\\fixtures\\public\\one.yaml` }), null);
  });
  test("a subagentsOnly entry is closed to subagents only", () => {
    assert.ok(denied("Read", { file_path: `${WT}\\scripts\\gen_cases.py` }, worker));
    assert.equal(run("Read", { file_path: `${ROOT}\\scripts\\gen_cases.py` }), null);
    assert.equal(run("Read", { file_path: `${WT}\\scripts\\build.py` }, worker), null);
  });
  test("allowWrite lets a folder be written but never read", () => {
    assert.equal(run("Write", { file_path: `${ROOT}\\generated\\out.json`, content: "" }), null);
    assert.ok(denied("Read", { file_path: `${ROOT}\\generated\\out.json` }));
  });
  test("ordinary files pass", () => {
    assert.equal(run("Read", { file_path: `${ROOT}\\src\\app.ts` }), null);
    assert.equal(run("Edit", { file_path: `${WT}\\src\\share\\codec.ts` }, worker), null);
    assert.equal(run("Read", { file_path: `${ROOT}\\answers-notes.md` }), null);
    assert.equal(run("Read", { file_path: "C:\\Users\\someone\\notes.txt" }), null);
  });
});

describe("path guard: Grep", () => {
  test("names and counts are always fine", () => {
    assert.equal(run("Grep", { pattern: "move", path: "answers" }), null);
    assert.equal(run("Grep", { pattern: "move", output_mode: "count" }), null);
  });
  test("content inside a protected folder is denied", () => {
    assert.ok(denied("Grep", { pattern: "x", path: `${ROOT}\\answers`, output_mode: "content" }));
    assert.ok(denied("Grep", { pattern: "x", path: "fixtures/private/deep", output_mode: "content" }));
  });
  test("content over a whole checkout, or a folder that holds a protected one, needs a filter that leaves them out", () => {
    assert.ok(denied("Grep", { pattern: "x", output_mode: "content" }));
    assert.ok(denied("Grep", { pattern: "x", path: ROOT, glob: "*.py", output_mode: "content" }));
    assert.ok(denied("Grep", { pattern: "x", path: ROOT, glob: "**/*", output_mode: "content" }));
    assert.ok(denied("Grep", { pattern: "x", path: WT, output_mode: "content" }, worker));
    assert.ok(denied("Grep", { pattern: "x", path: "C:\\dev", output_mode: "content" }));
    assert.ok(denied("Grep", { pattern: "x", path: `${ROOT}\\fixtures`, output_mode: "content" }));
    assert.equal(run("Grep", { pattern: "x", path: ROOT, glob: "*.ts", output_mode: "content" }), null);
    assert.equal(run("Grep", { pattern: "x", type: "ts", output_mode: "content" }), null);
    assert.equal(run("Grep", { pattern: "x", path: `${ROOT}\\fixtures`, glob: "*.json", output_mode: "content" }), null);
  });
  test("content in other folders passes", () => {
    assert.equal(run("Grep", { pattern: "x", path: `${ROOT}\\src`, output_mode: "content" }), null);
    assert.equal(run("Grep", { pattern: "x", path: "engine/core", output_mode: "content" }), null);
  });
});

describe("path guard: shell", () => {
  const sh = (command, extra) => denied("Bash", { command }, extra);
  const ps = (command) => denied("PowerShell", { command });
  test("printing protected files is denied", () => {
    assert.ok(sh("cat answers/set1/a.py"));
    assert.ok(sh("head -5 fixtures/private/one.yaml"));
    assert.ok(sh("grep -n move answers/set1/*.py"));
    assert.ok(sh("grep -rn move answers"));
    assert.ok(sh(`python -c "print(open('answers/set1/a.py').read())"`));
    assert.ok(sh("git show HEAD:answers/set1/a.py"));
    assert.ok(ps("Get-Content fixtures\\private\\one.yaml"));
    assert.ok(ps("type answers\\set1\\a.py"));
    assert.ok(sh("sed -n 1,5p scripts/gen_cases.py", worker));
    assert.ok(!sh("sed -n 1,5p scripts/gen_cases.py"));
  });
  test("patches must leave out the protected folders", () => {
    assert.ok(sh("git diff"));
    assert.ok(sh("git diff main...HEAD"));
    assert.ok(sh("git show abc1234"));
    assert.ok(sh("git log -p -3"));
    assert.ok(sh("git log -p --stat -3"));
    assert.ok(sh("gh pr diff 21"));
    assert.ok(sh("git diff -- ."));
    assert.ok(sh("git diff -- . ':!answers'"));
    assert.ok(sh("git diff -- answers"));
    assert.ok(sh("git diff -- fixtures"));
    assert.match(run("Bash", { command: "git diff" }).reason, /':!answers' ':!fixtures\/private' ':!generated'/);
  });
  test("scoped patches, stats and harmless commands pass", () => {
    for (const command of [
      "git diff -- src engine",
      "git diff main...HEAD -- . ':!answers' ':!fixtures/private' ':!generated'",
      "git diff -- fixtures ':!fixtures/private'",
      "git diff --stat",
      "git diff --stat -- answers",
      "git show --stat HEAD",
      "git show HEAD:src/app.ts",
      "git show HEAD:fixtures/private/index.yaml",
      "cat fixtures/private/index.yaml",
      "git log --oneline -5",
      "gh pr diff 21 --name-only",
      "ls answers/set1",
      "wc -l answers/set1/*.py",
      "git add answers/set5/a.py",
      "npm run test -- tests/answers.test.ts",
      "cat src/app.ts",
      "git status",
    ]) {
      assert.equal(run("Bash", { command }), null, command);
    }
  });
});

describe("context guard", () => {
  const dir = mkdtempSync(join(tmpdir(), "context-guard-"));
  const { limits } = DEFAULTS;
  const line = (type, tokens, extra = {}) => JSON.stringify({
    type, ...extra,
    message: { usage: { input_tokens: 2, cache_creation_input_tokens: 1000, cache_read_input_tokens: tokens - 1002 } },
  });

  test("reads the last assistant usage from a transcript", () => {
    const file = join(dir, "t.jsonl");
    writeFileSync(file, ['{"cut', line("assistant", 100_000), line("user", 999_999), line("assistant", 160_000), '{"type":"user"}'].join("\n"));
    assert.equal(contextTokens(file), 160_000);
    assert.equal(contextTokens(join(dir, "missing.jsonl")), null);
  });
  test("a subagent's transcript sits in the session's subagents folder", () => {
    const path = subagentTranscript({ transcript_path: join(dir, "s1.jsonl"), session_id: "s1", agent_id: "a9" });
    assert.equal(path, join(dir, "s1", "subagents", "agent-a9.jsonl"));
  });
  test("the orchestrator is warned once per step from the handoff point, and told to stop near the ceiling", () => {
    const state = {};
    assert.equal(onToolUse({}, 170_000, state), null); // past a worker's limit, well inside the orchestrator's
    assert.equal(onToolUse({}, limits.handoff - 1, state), null);
    assert.match(onToolUse({}, 250_000, state), /handoff at 250k, ceiling 300k.*`handoff` skill/);
    assert.equal(onToolUse({}, 259_000, state), null);
    assert.match(onToolUse({}, 261_000, state), /Finish the unit/);
    assert.match(onToolUse({}, 290_000, state), /close to the 300k ceiling\. Stop the current work now/);
  });
  test("a worker is told to wrap up from its limit", () => {
    const state = {};
    assert.equal(onToolUse({ agent_id: "a1" }, 149_000, state), null);
    assert.match(onToolUse({ agent_id: "a1" }, 150_000, state), /Status: partial/);
    assert.match(onToolUse({ agent_id: "a1" }, 160_000, state), /starts no further worker/);
  });
  test("the limits, the check command and the owner's word come from the config", () => {
    const config = withDefaults({ owner: "designer", check: "make check", limits: { handoff: 100_000, stop: 140_000, ceiling: 150_000, worker: 80_000 } });
    assert.equal(onToolUse({}, 99_000, {}, config), null);
    assert.match(onToolUse({}, 100_000, {}, config), /handoff at 100k, ceiling 150k.*the designer can/);
    assert.match(onToolUse({ agent_id: "a1" }, 80_000, {}, config), /`make check`/);
    assert.match(onStop({}, 120_000, { crossedAt: 1000 }, 500, config), /past the 100k handoff point/);
  });
  test("stopping past the handoff point is blocked once until handoff.md is rewritten", () => {
    const state = { crossedAt: 1000 };
    assert.match(onStop({}, 270_000, state, 500), /handoff\.md/);
    assert.equal(onStop({}, 270_000, state, 2000), null);
    assert.equal(onStop({ stop_hook_active: true }, 270_000, state, 500), null);
    assert.equal(onStop({}, 240_000, {}, null), null);
  });
  after(() => rmSync(dir, { recursive: true, force: true }));
});

describe("session start", () => {
  const handoff = "# Handoff\n\nintro\n\n## Resume card\n\n- Phase: build\n### WPs\n| a | b |\n\n## Gotchas that still bite\n\nlong\n";
  test("injects the Resume card only", () => {
    const card = resumeCard(handoff);
    assert.match(card, /^## Resume card/);
    assert.match(card, /### WPs/);
    assert.doesNotMatch(card, /## Gotchas/);
    assert.match(startContext(handoff), /`start-session` skill/);
    assert.match(startContext(null), /missing/);
    assert.match(startContext(handoff, withDefaults({ project: "Some Project", owner: "designer" })), /Some Project\..*waiting on the designer/);
  });
});
