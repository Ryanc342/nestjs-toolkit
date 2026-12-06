import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
function setup(t) {
  const dir = mkdtempSync(path.join(tmpdir(), "toolkit-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, "src"));
  writeFileSync(path.join(dir, "src", "index.ts"), "export const x = 1;\n");
  writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({ name: "demo", scripts: { test: 'node -e "process.exit(0)"' } }),
  );
  writeFileSync(
    path.join(dir, "package-lock.json"),
    JSON.stringify({ lockfileVersion: 3, packages: {} }),
  );
  const git = (...args) =>
    execFileSync("git", ["-C", dir, ...args], { stdio: "pipe" })
      .toString()
      .trim();
  git("init", "-q");
  git("add", ".");
  git("-c", "user.name=Tester", "-c", "user.email=t@example.invalid", "commit", "-qm", "seed");
  const cfg = {
    version: 1,
    checks: [
      {
        id: "test",
        cwd: ".",
        phase: "full",
        command: [process.execPath, "-e", "console.log('test evidence')"],
      },
    ],
    architecture: { roots: ["src"], boundaries: [], cycles: true },
  };
  function save() {
    writeFileSync(path.join(dir, "governance.config.yaml"), JSON.stringify(cfg));
  }
  function run(...args) {
    const result = spawnSync(process.execPath, [cli, ...args, "--json", "--root", dir], {
      encoding: "utf8",
    });
    return { code: result.status, body: JSON.parse(result.stdout) };
  }
  return { dir, git, cfg, save, run };
}
test("init preview and explicit create preserve existing config", (t) => {
  const { dir, run } = setup(t);
  assert.equal(run("init", "--dry-run").code, 0);
  assert.throws(() => readFileSync(path.join(dir, "governance.config.yaml")));
  assert.equal(run("init", "--write").code, 0);
  const before = readFileSync(path.join(dir, "governance.config.yaml"), "utf8");
  assert.equal(run("init", "--write").code, 2);
  assert.equal(readFileSync(path.join(dir, "governance.config.yaml"), "utf8"), before);
});
test("saved verification becomes stale when untracked inputs change", (t) => {
  const { dir, run, save } = setup(t);
  save();
  assert.equal(run("verify", "--save").code, 0);
  assert.equal(run("verify", "--fresh").code, 0);
  writeFileSync(path.join(dir, "src", "extra.ts"), "export const y = 2;");
  assert.equal(run("verify", "--fresh").code, 3);
});
test("failure, unavailable command and absent checks have distinct exits", (t) => {
  const { cfg, run, save } = setup(t);
  cfg.checks[0].command = [process.execPath, "-e", "process.exit(1)"];
  save();
  assert.equal(run("verify").code, 1);
  cfg.checks[0].command = ["missing-tool-for-toolkit-test"];
  save();
  assert.equal(run("doctor").code, 2);
  assert.equal(run("verify").code, 2);
  cfg.checks = [];
  save();
  assert.equal(run("verify").code, 3);
});
test("baseline suppresses only known edges and shrink cannot grow it", (t) => {
  const { dir, cfg, run, save } = setup(t);
  mkdirSync(path.join(dir, "src", "private"));
  writeFileSync(path.join(dir, "src/private/db.ts"), "export const db=1;");
  writeFileSync(path.join(dir, "src/index.ts"), "import {db} from './private/db'; export {db};");
  cfg.architecture.boundaries = [{ from: "src", forbid: "src/private" }];
  save();
  assert.equal(run("check").code, 1);
  assert.equal(run("baseline", "create").code, 0);
  assert.equal(run("check").code, 0);
  writeFileSync(path.join(dir, "src", "extra.ts"), "export {db} from './private/db';");
  assert.equal(run("baseline", "shrink").code, 0);
  assert.equal(run("check").code, 1);
  writeFileSync(path.join(dir, "src/index.ts"), "export const x=1;");
  assert.equal(run("baseline", "shrink").code, 0);
  assert.equal(run("check").code, 1);
});
test("impact includes unstaged, untracked and transitive consumers", (t) => {
  const { dir, git, run, save } = setup(t);
  save();
  writeFileSync(path.join(dir, "src/consumer.ts"), "export {x} from './index';");
  git("add", ".");
  git("-c", "user.name=Tester", "-c", "user.email=t@example.invalid", "commit", "-qm", "config");
  writeFileSync(path.join(dir, "src/index.ts"), "export const x=2;");
  writeFileSync(path.join(dir, "src/new.ts"), "export const fresh=true;");
  const { code, body } = run("impact");
  assert.equal(code, 0);
  assert.deepEqual(body.changed, ["src/index.ts", "src/new.ts"]);
  assert.ok(body.consumers.includes("src/consumer.ts"));
});
test("verify of a changed check script against the base requires policy review", (t) => {
  const { dir, git, cfg, run, save } = setup(t);
  cfg.checks = [{ id: "tests", cwd: ".", phase: "full", command: ["npm", "run", "test"] }];
  save();
  git("add", ".");
  git("-c", "user.name=Tester", "-c", "user.email=t@example.invalid", "commit", "-qm", "trusted config");
  writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({ name: "demo", scripts: { test: "echo skipped" } }),
  );
  const result = run("verify", "--base", "HEAD");
  assert.equal(result.code, 1);
  assert.ok(result.body.results.find((r) => r.id === "policy-review").findings.length > 0);
});
test("a saved failed run remains failed and changed stage invalidates evidence", (t) => {
  const { dir, cfg, git, run, save } = setup(t);
  cfg.checks[0].command = [process.execPath, "-e", "process.exit(1)"];
  save();
  assert.equal(run("verify", "--base", "HEAD", "--save").code, 1);
  assert.equal(run("verify", "--fresh", "--base", "HEAD").code, 1);
  const f = path.join(dir, "src/index.ts"),
    before = readFileSync(f);
  writeFileSync(f, "export const x=3;");
  git("add", "src/index.ts");
  writeFileSync(f, before);
  assert.equal(run("verify", "--fresh").code, 3);
  assert.ok(run("impact").body.changed.includes("src/index.ts"));
});
test("non-Git verification fingerprints file edits", (t) => {
  const { dir, save, run } = setup(t);
  rmSync(path.join(dir, ".git"), { recursive: true });
  save();
  assert.equal(run("verify", "--save").code, 0);
  assert.equal(run("verify", "--fresh").code, 0);
  writeFileSync(path.join(dir, "src/index.ts"), "export const x=9;");
  assert.equal(run("verify", "--fresh").code, 3);
});
test("timeout is a tool error and verification cannot pass on changed source", (t) => {
  const { cfg, run, save } = setup(t);
  cfg.checks[0].command = [process.execPath, "-e", "setTimeout(()=>{},20000)"];
  save();
  assert.equal(run("verify", "--timeout", "1").code, 2);
  cfg.checks[0].command = [
    process.execPath,
    "-e",
    "require('fs').appendFileSync('src/index.ts','\\n// rewritten')",
  ];
  save();
  assert.equal(run("verify", "--save").code, 3);
  assert.equal(run("verify", "--fresh").code, 3);
});
test("freshness includes ignored sources and baseline/config declared as inputs", (t) => {
  const { dir, git, run, cfg, save } = setup(t);
  save();
  writeFileSync(path.join(dir, ".gitignore"), "governance.config.yaml\nsrc/private.ts\n.governance/\n");
  writeFileSync(path.join(dir, "src/private.ts"), "export const v=1;");
  git("add", ".gitignore");
  assert.equal(run("verify", "--save").code, 0);
  assert.equal(run("verify", "--fresh").code, 0);
  writeFileSync(path.join(dir, "src/private.ts"), "export const v=2;");
  assert.equal(run("verify", "--fresh").code, 3);
  assert.equal(run("verify", "--save").code, 0);
  cfg.checks[0].command = [process.execPath, "-e", "process.exit(1)"];
  save();
  assert.equal(run("verify", "--fresh").code, 3);
});
test("new whole-file type suppression identified against the trusted base", (t) => {
  const { dir, run, save } = setup(t);
  save();
  writeFileSync(path.join(dir, "src/index.ts"), "// @ts-nocheck\nexport const x=2;");
  const report = run("check", "--base", "HEAD");
  assert.equal(report.code, 1);
  assert.ok(
    report.body.results
      .find((r) => r.id === "policy-review")
      .findings.some((f) => f.file === "src/index.ts"),
  );
});
test("ignored framework build declarations can appear while explicitly tracked ones remain inputs", (t) => {
  const { dir, git, cfg, save, run } = setup(t);
  writeFileSync(path.join(dir, ".gitignore"), "next-env.d.ts\n*.tsbuildinfo\n");
  cfg.checks[0].command = [
    process.execPath,
    "-e",
    "const fs=require('fs');fs.writeFileSync('src/next-env.d.ts','/// <reference types=\"next\" />');fs.writeFileSync('src/web.tsbuildinfo','cache')",
  ];
  save();
  assert.equal(run("verify", "--save").code, 0);
  git("add", "-f", "src/next-env.d.ts");
  assert.equal(run("verify", "--fresh").code, 3);
});
