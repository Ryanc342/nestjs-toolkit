import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

function project(t) {
  const root = mkdtempSync(join(tmpdir(), "audit-helpers-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (name, text) => writeFileSync(join(root, name), text);
  const git = (...args) => execFileSync("git", args, { cwd: root, stdio: "pipe" }).toString().trim();
  const commit = (subject) => {
    git("add", ".");
    git("-c", "user.name=Tester", "-c", "user.email=tester@example.invalid", "commit", "-qm", subject);
  };
  const measure = (name, ...args) => {
    const script = fileURLToPath(
      new URL("../skills/codebase-audit/scripts/" + name + ".mjs", import.meta.url),
    );
    return spawnSync(process.execPath, [script, "--scope", "scope.json", ...args], {
      cwd: root,
      encoding: "utf8",
    });
  };
  git("init", "-q");
  write("scope.json", JSON.stringify(["service.ts", "page.ts"]));
  write("service.ts", "export const open = true;\n");
  write("page.ts", "import { open } from './service';\nexport const shown = open;\n");
  write("out-of-scope.ts", "export const x = 3;\n");
  commit("fixture");
  return { write, git, commit, measure };
}

test("audit graph measures consumers within the declared source inventory", (t) => {
  const { measure } = project(t);
  const result = measure("graph");
  assert.equal(result.status, 0, result.stderr);
  const { nodes, edges, files, runtimeCycleEvidence } = JSON.parse(result.stdout);
  assert.equal(nodes, 2);
  assert.ok(edges.some((e) => e.from === "page.ts" && e.to === "service.ts"));
  assert.equal(files.find((f) => f.path === "service.ts").consumerReach, 1);
  assert.deepEqual(runtimeCycleEvidence, []);
});

test("audit history uses the selected revision window and distinguishes unavailable comparison evidence", (t) => {
  const { write, commit, git, measure } = project(t);
  const base = git("rev-parse", "HEAD");
  write("service.ts", "export const open = false;\n");
  commit("fix inclusion");
  const r = measure("history", "--base", base, "--since", "2000-01-01");
  assert.equal(r.status, 0, r.stderr);
  const data = JSON.parse(r.stdout);
  assert.equal(data.head, git("rev-parse", "HEAD"));
  assert.equal(data.commitsInScope, 1);
  assert.equal(data.reworkCandidates, null);
  assert.equal(data.rewrite, null);
  assert.equal(data.files.find((f) => f.path === "service.ts").commits, 1);
  assert.ok(!data.files.some((f) => f.path === "out-of-scope.ts"));
  assert.equal(git("status", "--porcelain"), "");
  assert.notEqual(measure("history", "--base", "absent-revision").status, 0);
});
