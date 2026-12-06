import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
function setup(t) {
  const dir = mkdtempSync(path.join(tmpdir(), "toolkit-deps-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, "src"));
  writeFileSync(path.join(dir, "src", "index.ts"), "export const x = 1;\n");
  writeFileSync(
    path.join(dir, "governance.config.yaml"),
    JSON.stringify({
      version: 1,
      checks: [
        { id: "test", cwd: ".", phase: "full", command: [process.execPath, "-e", "0"] },
      ],
      architecture: { roots: ["src"], boundaries: [], cycles: true },
    }),
  );
  const manifest = (text) => writeFileSync(path.join(dir, "governance.dependencies.yaml"), text);
  const skill = (where, name) => {
    mkdirSync(path.join(dir, where, "skills", name), { recursive: true });
    writeFileSync(path.join(dir, where, "skills", name, "SKILL.md"), "# s\n");
  };
  const run = (...args) => {
    const r = spawnSync(process.execPath, [cli, ...args, "--json", "--root", dir], {
      encoding: "utf8",
    });
    return { code: r.status, json: JSON.parse(r.stdout) };
  };
  return { dir, manifest, skill, run };
}
const entry = (required) =>
  `version: 1\nskills:\n  - name: nestjs\n    source: "npm:@nestjs/skills"\n    version: "1.0.0"\n    required: ${required}\n`;
test("doctor without manifest is unchanged", (t) => {
  const { run } = setup(t);
  const r = run("doctor");
  assert.equal(r.code, 0);
  assert.equal(r.json.results.filter((x) => x.id.startsWith("dependenc")).length, 0);
});
test("required skill present in both directories passes", (t) => {
  const { manifest, skill, run } = setup(t);
  manifest(entry("true"));
  skill(".agents", "nestjs");
  skill(".claude", "nestjs");
  const r = run("doctor");
  assert.equal(r.code, 0);
  assert.equal(r.json.results.find((x) => x.id === "dependency:nestjs").status, "PASS");
});
test("required skill missing from .claude is UNVERIFIED with exit 3", (t) => {
  const { manifest, skill, run } = setup(t);
  manifest(entry("true"));
  skill(".agents", "nestjs");
  const r = run("doctor");
  assert.equal(r.code, 3);
  const d = r.json.results.find((x) => x.id === "dependency:nestjs");
  assert.equal(d.status, "UNVERIFIED");
  assert.match(d.detail, /\.claude\/skills\/nestjs\/SKILL\.md/);
});
test("conditional skill is reported N/A and does not fail", (t) => {
  const { manifest, run } = setup(t);
  manifest(entry("ui-task"));
  const r = run("doctor");
  assert.equal(r.code, 0);
  const d = r.json.results.find((x) => x.id === "dependency:nestjs");
  assert.equal(d.status, "N/A");
  assert.equal(d.detail, "Required when ui-task");
});
test("malformed manifest and unknown required value are configuration errors", (t) => {
  const { manifest, run } = setup(t);
  for (const text of [
    "version: 1\nskills: [\n",
    entry("sometimes"),
    "version: 1\nskills:\n  - name: nestjs\n    required: true\n",
    "version: 1\nskills:\n  - name: ../x\n    source: npm:a\n    version: '1'\n    required: true\n",
    "- just\n- a list\n",
    "version: 2\nskills: []\n",
  ]) {
    manifest(text);
    const r = run("doctor");
    assert.equal(r.code, 2, text);
    assert.equal(r.json.results.find((x) => x.id === "dependencies").status, "ERROR");
  }
});
test("init preview carries the manifest template only when absent", (t) => {
  const { dir, manifest, run } = setup(t);
  const first = run("init");
  assert.equal(typeof first.json.dependenciesTemplate, "string");
  assert.match(first.json.dependenciesTemplate, /vercel-composition-patterns/);
  assert.match(first.json.dependenciesTemplate, /"<pin>"/);
  rmSync(path.join(dir, "governance.config.yaml"));
  const w = run("init", "--write");
  assert.equal(w.code, 0);
  assert.equal(
    spawnSync("test", ["-e", path.join(dir, "governance.dependencies.yaml")]).status,
    1,
  );
  manifest(entry("true"));
  assert.equal(run("init").json.dependenciesTemplate, undefined);
});
test("skill directory symlinked outside the project passes; dangling link is UNVERIFIED", (t) => {
  const { dir, manifest, skill, run } = setup(t);
  const outside = mkdtempSync(path.join(tmpdir(), "toolkit-deps-outside-"));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  writeFileSync(path.join(outside, "SKILL.md"), "# s\n");
  manifest(entry("true"));
  skill(".agents", "nestjs");
  mkdirSync(path.join(dir, ".claude", "skills"), { recursive: true });
  symlinkSync(outside, path.join(dir, ".claude", "skills", "nestjs"), "dir");
  let r = run("doctor");
  assert.equal(r.code, 0);
  assert.equal(r.json.results.find((x) => x.id === "dependency:nestjs").status, "PASS");
  rmSync(path.join(dir, ".claude", "skills", "nestjs"));
  symlinkSync(path.join(outside, "missing"), path.join(dir, ".claude", "skills", "nestjs"), "dir");
  r = run("doctor");
  assert.equal(r.code, 3);
  assert.equal(r.json.results.find((x) => x.id === "dependency:nestjs").status, "UNVERIFIED");
});
