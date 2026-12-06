import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const names = ["fullstack-governance", "page-design", "codebase-audit"];
function fixture(t) {
  const temp = mkdtempSync(join(tmpdir(), "toolkit-skills-"));
  const root = join(temp, "app");
  mkdirSync(root);
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const dir = join(root, ".claude", "skills");
  function run(...options) {
    const result = spawnSync(process.execPath, [cli, "skills", "--root", root, "--json", ...options], {
      encoding: "utf8",
    });
    return { code: result.status, report: JSON.parse(result.stdout) };
  }
  return { root, temp, dir, run };
}

test("bundled skills preview, install and reactivation use the same three package resources", (t) => {
  const { root, dir, run } = fixture(t);
  const preview = run();
  assert.equal(preview.code, 0, JSON.stringify(preview.report));
  assert.equal(existsSync(join(root, ".claude")), false);
  assert.deepEqual(
    preview.report.skills.map((s) => s.name),
    names,
  );
  assert.equal(run("--write").code, 0);
  for (const name of names) {
    assert.ok(readFileSync(join(dir, name, "SKILL.md"), "utf8").includes("name: " + name));
    assert.ok(!readlinkSync(join(dir, name)).startsWith("/"));
    const source = fileURLToPath(new URL("../skills/" + name + "/", import.meta.url));
    assert.equal(realpathSync(join(dir, name)), realpathSync(source));
  }
  assert.ok(run("--write").report.skills.every((s) => s.state === "active"));
});

test("one local conflict preserves every existing skill and creates no other links", (t) => {
  const { dir, run } = fixture(t);
  mkdirSync(join(dir, "codebase-audit"), { recursive: true });
  writeFileSync(join(dir, "codebase-audit", "SKILL.md"), "project edits");
  assert.equal(run("--write").code, 2);
  assert.equal(readFileSync(join(dir, "codebase-audit", "SKILL.md"), "utf8"), "project edits");
  assert.equal(existsSync(join(dir, "page-design")), false);
});

test("dangling foreign links and out-of-project skill directories are preserved", (t) => {
  const { root, temp, dir, run } = fixture(t);
  mkdirSync(dir, { recursive: true });
  symlinkSync("../missing", join(dir, "page-design"));
  assert.equal(run("--write").code, 2);
  assert.equal(readlinkSync(join(dir, "page-design")), "../missing");
  rmSync(join(root, ".claude"), { recursive: true });
  const outside = resolve(temp, "outside");
  mkdirSync(outside);
  symlinkSync(outside, join(root, ".claude"), "dir");
  assert.equal(run("--write").code, 2);
  assert.equal(existsSync(join(outside, "skills")), false);
});

test("activation survives a workspace package store upgrade and removal of the previous version", (t) => {
  const { root, dir } = fixture(t);
  const modules = join(root, "node_modules");
  const pkg = "nestjs-nextjs-ai-toolkit";
  const source = fileURLToPath(new URL("../", import.meta.url));
  mkdirSync(modules);
  for (const dep of ["typescript", "yaml"])
    symlinkSync(join(source, "node_modules", dep), join(modules, dep), "dir");
  function useVersion(version) {
    const store = join(modules, ".store", version, pkg);
    mkdirSync(store, { recursive: true });
    cpSync(join(source, "dist"), join(store, "dist"), { recursive: true });
    cpSync(join(source, "package.json"), join(store, "package.json"));
    for (const name of names) {
      mkdirSync(join(store, "skills", name), { recursive: true });
      writeFileSync(join(store, "skills", name, "SKILL.md"), version);
    }
    symlinkSync(join(".store", version, pkg), join(modules, pkg), "dir");
    return store;
  }
  const oldStore = useVersion("old");
  const run = () =>
    spawnSync(process.execPath, [join(modules, pkg, "dist", "cli.js"), "skills", "--root", root, "--write"], {
      encoding: "utf8",
    });
  assert.equal(run().status, 0);
  rmSync(join(modules, pkg));
  useVersion("new");
  rmSync(oldStore, { recursive: true });
  assert.equal(run().status, 0, "managed project links must follow the stable package entry");
  for (const name of names) assert.equal(readFileSync(join(dir, name, "SKILL.md"), "utf8"), "new");
});

test("write creates only .claude/skills links and never a Codex directory", (t) => {
  const { root, dir, run } = fixture(t);
  const { code, report } = run("--write");
  assert.equal(code, 0, JSON.stringify(report));
  assert.equal(existsSync(join(root, ".agents")), false);
  assert.deepEqual(
    report.skills.map((s) => s.path),
    names.map((name) => ".claude/skills/" + name),
  );
  for (const name of names) assert.ok(lstatSync(join(dir, name)).isSymbolicLink());
});

test("--agent is no longer accepted", (t) => {
  const { root } = fixture(t);
  const result = spawnSync(process.execPath, [cli, "skills", "--root", root, "--agent", "claude"], {
    encoding: "utf8",
  });
  assert.equal(result.status, 2);
  assert.equal(existsSync(join(root, ".claude")), false);
});
