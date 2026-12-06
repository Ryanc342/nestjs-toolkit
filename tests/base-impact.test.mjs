import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { baseImpact } from "../dist/base-impact.js";

const scope = (roots) => ({ roots, boundaries: [], cycles: true });
function repo(t) {
  const dir = mkdtempSync(join(tmpdir(), "base-impact-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" }).trim();
  git("init", "-q");
  const write = (name, data) => {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), data);
  };
  const commit = () => {
    git("add", ".");
    git("-c", "user.name=Test", "-c", "user.email=t@example.invalid", "commit", "-qm", "seed");
    return git("rev-parse", "HEAD");
  };
  return { dir, write, commit };
}

test("deleted target recovers importers and transitive consumers from prior roots with inherited aliases", (t) => {
  const { dir, write, commit } = repo(t);
  write(
    "app/governance.config.yaml",
    JSON.stringify({ version: 1, checks: [], architecture: scope(["old-ui"]) }),
  );
  write("app/tsconfig.json", '{"extends":"./config/base.json"}');
  write(
    "app/config/base.json",
    '{"compilerOptions":{"baseUrl":"..","paths":{"@shared/*":["shared/*"]}}}',
  );
  write("app/shared/value.ts", "export const value = 1;");
  write("app/shared/barrel.ts", 'export * from "./value";');
  write("app/old-ui/app.ts", 'import "@shared/barrel";');
  write("app/old-ui/top.ts", 'import "./app";');
  write("app/unrelated/large.ts", "z".repeat(3 * 1024 * 1024));
  write("other/src/outside.ts", 'import "../../app/shared/value";');
  const head = commit();
  rmSync(join(dir, "app/shared/value.ts"));
  const actual = baseImpact(join(dir, "app"), head, ["shared/value.ts"], scope(["new-ui"]));
  assert.deepEqual(actual.limitations, []);
  assert.deepEqual(actual.consumers, ["old-ui/app.ts", "old-ui/top.ts", "shared/barrel.ts"]);
});

test("rename recovers an importer removed in the current worktree without executing tracked scripts", (t) => {
  const { dir, write, commit } = repo(t);
  write("src/old.ts", "export const value = 1;");
  write("src/caller.ts", 'import "./old";');
  write("src/style.css", "body {}");
  write("src/screen.ts", 'import "./style.css";');
  write("package.json", JSON.stringify({ scripts: { prepare: "touch RAN_PREPARE" } }));
  const head = commit();
  renameSync(join(dir, "src/old.ts"), join(dir, "src/new.ts"));
  write("src/caller.ts", "export {};");
  assert.deepEqual(baseImpact(dir, head, ["src/old.ts", "src/new.ts"], scope(["src"])), {
    consumers: ["src/caller.ts"],
    limitations: [],
  });
  assert.deepEqual(baseImpact(dir, head, ["src/style.css"], scope(["src"])).consumers, [
    "src/screen.ts",
  ]);
  assert.equal(existsSync(join(dir, "RAN_PREPARE")), false);
});

test("unsafe scope and symlinks never expose outside project files", (t) => {
  const { dir, write, commit } = repo(t);
  write("outside/private.ts", 'export const secret = "DONT_PRINT_CONTENTS";');
  write("app/src/main.ts", 'import "./link";');
  symlinkSync("../../outside/private.ts", join(dir, "app/src/link.ts"));
  const head = commit();
  const local = join(dir, "app");
  for (const config of [scope(["../outside"]), scope(["src"])]) {
    const result = baseImpact(local, head, ["src/link.ts"], config);
    assert.ok(result.limitations.length);
    assert.deepEqual(result.consumers, []);
    assert.doesNotMatch(JSON.stringify(result), /DONT_PRINT_CONTENTS/);
  }
  assert.ok(baseImpact(local, "--unsafe", ["src/main.ts"], scope(["src"])).limitations.length);
  assert.ok(baseImpact(local, head, ["../outside/private.ts"], scope(["src"])).limitations.length);
});

test("oversized selected sources are incomplete, and a new untracked path has no base consumers", (t) => {
  const { dir, write, commit } = repo(t);
  write("src/large.ts", "z".repeat(3 * 1024 * 1024));
  const head = commit();
  assert.ok(
    baseImpact(dir, head, ["src/large.ts"], scope(["src"])).limitations.some((s) =>
      s.includes("large.ts"),
    ),
  );
  assert.deepEqual(baseImpact(dir, head, ["src/new.ts"], scope(["src"])), {
    consumers: [],
    limitations: [],
  });
});
