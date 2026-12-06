import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const scripts = fileURLToPath(
  new URL("../skills/codebase-audit/scripts/", import.meta.url),
);

function fixture(t) {
  const parent = mkdtempSync(path.join(tmpdir(), "toolkit-audit-"));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const cwd = path.join(parent, "source");
  mkdirSync(cwd);
  const git = (args, date) => {
    const env = { ...process.env };
    if (date) {
      env.GIT_COMMITTER_DATE = date;
      env.GIT_AUTHOR_DATE = date;
    }
    const cmd = spawnSync("git", args, { cwd, env, encoding: "utf8" });
    assert.equal(cmd.status, 0, cmd.stderr);
    return cmd.stdout.trim();
  };
  git(["init", "-q"]);
  const write = (file, contents) =>
    writeFileSync(path.join(cwd, file), contents);
  const commit = (subject, date) => {
    git(["add", "."]);
    return git(
      [
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=test@example.invalid",
        "commit",
        "-qm",
        subject,
      ],
      date,
    );
  };
  const scope = path.join(parent, "scope.json");
  const measure = (name, project, ...args) =>
    spawnSync(
      process.execPath,
      [path.join(scripts, name + ".mjs"), "--scope", scope, ...args],
      { cwd: project, encoding: "utf8" },
    );
  const read = (cmd) => {
    assert.equal(cmd.status, 0, cmd.stderr);
    return JSON.parse(cmd.stdout);
  };
  return { cwd, parent, scope, git, write, commit, measure, read };
}

test("history preserves special paths, UTC boundaries, rework, rewrite and migration evidence", (t) => {
  const { cwd, scope, write, commit, measure, read } = fixture(t);
  const files = ["first file.ts", "other\tfile.ts", "db/migrations/one.sql"];
  writeFileSync(scope, JSON.stringify(files));
  mkdirSync(path.join(cwd, "db/migrations"), { recursive: true });
  for (const file of files) write(file, "prior\n");
  commit("before window", "2025-05-02T01:59:59+02:00");
  for (let i = 0; i < 6; i++) {
    for (const file of files) write(file, String(i) + "\n");
    commit(
      i % 2 ? "fix day limit" : "change day limit",
      "2025-05-02T02:00:0" + i + "+02:00",
    );
  }
  const data = read(
    measure(
      "history",
      cwd,
      "--since",
      "2025-05-02",
      "--previous",
      "2025-05-02",
      "--migration-root",
      "db/migrations",
    ),
  );
  assert.equal(data.commitsInScope, 6);
  assert.equal(data.cochange.length, 3);
  assert.ok(
    data.cochange.every((pair) => pair.count === 6 && pair.ratio === 1),
  );
  assert.equal(data.reworkCandidates.length, 2);
  assert.deepEqual(data.rewrite, {
    deleted: 18,
    previouslyTouchedDeleted: 15,
    ratio: 0.8333,
  });
  assert.equal(data.schemaChanges.length, 6);
  assert.ok(data.schemaChanges.every((item) => item.otherFiles === 2));
  assert.deepEqual(
    data.files.map((item) => item.path).sort(),
    [...files].sort(),
  );
  assert.ok(
    data.files.every(
      (item) => item.currentLines === 1 && item.relativeChurn === 12,
    ),
  );
});

test("history identifies shallow and unavailable inputs without manufacturing clean evidence", (t) => {
  const { cwd, parent, scope, write, commit, git, measure, read } = fixture(t);
  writeFileSync(scope, '["entry.ts"]');
  assert.notEqual(measure("history", cwd).status, 0); // Unborn HEAD.
  write("entry.ts", "export const ready=false;\n");
  commit("first", "2025-05-01T12:00:00Z");
  write("entry.ts", "export const ready=true;\n");
  commit("second", "2025-05-02T12:00:00Z");
  const shallow = path.join(parent, "clone");
  git(["clone", "--quiet", "--depth=1", pathToFileURL(cwd).href, shallow]);
  const limited = read(measure("history", shallow, "--since", "2025-05-01"));
  assert.equal(limited.shallow, true);
  assert.equal(limited.commitsInScope, 1);
  assert.equal(limited.rewrite, null);
  assert.equal(limited.schemaChanges, null);
  assert.notEqual(measure("history", cwd, "--since", "2025-02-30").status, 0);
  assert.notEqual(
    measure("history", cwd, "--since", "2025-04-01", "--previous", "2025-03-01")
      .status,
    0,
  );
  writeFileSync(scope, "[]");
  assert.notEqual(measure("history", cwd).status, 0);
  assert.notEqual(measure("graph", cwd).status, 0);
});

test("graph includes type-only edges in reach and reserves cycle evidence for runtime edges", (t) => {
  const { cwd, scope, write, measure, read } = fixture(t);
  write("a.ts", "import type { B } from './b'; export type A = { b: B };\n");
  write("b.ts", "import type { A } from './a'; export type B = { a: A };\n");
  write("idle.ts", "export const untouched = 2;\n");
  writeFileSync(scope, JSON.stringify(["a.ts", "b.ts", "idle.ts"]));
  const types = read(measure("graph", cwd));
  assert.equal(types.nodes, 3);
  assert.equal(types.edges.length, 2);
  assert.equal(types.fractionOfOtherFilesReached, 2 / 6);
  assert.deepEqual(types.runtimeCycleEvidence, []);
  assert.equal(types.files.find((f) => f.path === "idle.ts").fanIn, 0);
  write(
    "a.ts",
    "import { getB } from './b'; export function getA() { return getB(); }\n",
  );
  write(
    "b.ts",
    "import { getA } from './a'; export function getB() { return getA(); }\n",
  );
  const values = read(measure("graph", cwd));
  assert.ok(
    values.runtimeCycleEvidence.some(
      (f) => f.rule === "ARC-04" && f.file === "a.ts" && f.subject === "b.ts",
    ),
  );
  writeFileSync(scope, JSON.stringify(["idle.ts"]));
  const one = read(measure("graph", cwd));
  assert.equal(one.fractionOfOtherFilesReached, null);
});
