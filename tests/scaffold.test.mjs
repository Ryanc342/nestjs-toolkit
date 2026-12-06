import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { parse } from "yaml";

const url = (path) => new URL("../" + path, import.meta.url);
const read = (path) => readFileSync(url(path), "utf8");
const scaffold = "templates/scaffold/";

test("scaffold ships the verified infrastructure files", () => {
  for (const file of [
    "package.json",
    "pnpm-workspace.yaml",
    "pnpm-lock.yaml",
    "turbo.json",
    "docker-compose.yml",
    "docker/mysql/init.sql",
    "gitignore",
    ".github/workflows/ci.yml",
    "governance.config.yaml",
    "governance.dependencies.yaml",
    "CLAUDE.md",
    "README.md",
    "apps/api/.env.example",
    "apps/api/prisma/schema.prisma",
    "apps/api/prisma.config.ts",
    "apps/api/src/auth/auth.ts",
    "apps/api/src/auth/session.guard.ts",
    "apps/api/src/bootstrap.ts",
    "apps/api/test/app.e2e-spec.ts",
    "apps/web/.env.example",
    "apps/web/components.json",
    "apps/web/next.config.ts",
    "apps/web/src/lib/auth-client.ts",
  ])
    assert.ok(existsSync(url(scaffold + file)), "missing " + file);
});

test("scaffold leaves out local and generated state", () => {
  for (const path of [
    ".gitignore",
    "node_modules",
    "apps/api/.env",
    "apps/web/.env.local",
    "apps/api/dist",
    "apps/api/src/generated",
    "apps/web/.next",
    ".agents",
    "apps/api/.agents",
    "apps/api/.claude",
  ])
    assert.equal(existsSync(url(scaffold + path)), false, "should not ship " + path);
  assert.match(read(scaffold + "gitignore"), /^\.env$/m);
  assert.match(read(scaffold + "gitignore"), /apps\/api\/src\/generated/);
});

test("scaffold targets MySQL through Prisma and keeps the auth origin check on", () => {
  assert.match(read(scaffold + "apps/api/prisma/schema.prisma"), /provider = "mysql"/);
  for (const table of ["user", "session", "account", "verification"])
    assert.match(read(scaffold + "apps/api/prisma/schema.prisma"), new RegExp(`@@map\\("${table}"\\)`));
  const auth = read(scaffold + "apps/api/src/auth/auth.ts");
  assert.match(auth, /disableOriginCheck: false/);
  assert.match(auth, /provider: 'mysql'/);
  assert.match(read(scaffold + "docker-compose.yml"), /image: mysql:8\.4/);
});

test("CI services, env and governance commands stay in step", () => {
  const ci = parse(read(scaffold + ".github/workflows/ci.yml"));
  const job = ci.jobs["build-and-test"];
  assert.deepEqual(Object.keys(job.services).sort(), ["mysql", "redis"]);
  const turbo = JSON.parse(read(scaffold + "turbo.json"));
  const apiEnv = [...read(scaffold + "apps/api/src/config/env.ts").matchAll(/^  ([A-Z_]+):/gm)].map((m) => m[1]);
  for (const name of apiEnv.filter((n) => n !== "NODE_ENV" && n !== "PORT")) {
    assert.ok(name in job.env, "CI env lacks " + name);
    assert.ok(turbo.globalPassThroughEnv.includes(name), "turbo does not pass " + name);
    assert.match(read(scaffold + "apps/api/.env.example"), new RegExp("^" + name + "=", "m"));
  }
  const norm = (cmd) => cmd.replace(/^pnpm run /, "pnpm ");
  const steps = job.steps.map((s) => s.run).filter(Boolean).map(norm);
  const governance = parse(read(scaffold + "governance.config.yaml"));
  for (const check of governance.checks)
    assert.ok(steps.includes(norm(check.command.join(" "))), "CI does not run " + check.command.join(" "));
  for (const step of job.steps.filter((s) => s.uses))
    assert.match(step.uses, /@[0-9a-f]{40}$/, "unpinned action " + step.uses);
});

test("scaffold CLAUDE.md shares every section after the stack with the template", () => {
  const tail = (text) => text.slice(text.indexOf("## 技术栈"));
  const template = tail(read("templates/CLAUDE.md"));
  const project = tail(read(scaffold + "CLAUDE.md"));
  const differs = (a, b) => a.replace(/^- .*项目填写.*$|^- 交付前在根目录运行.*$/m, "") !== b.replace(/^- .*项目填写.*$|^- 交付前在根目录运行.*$/m, "");
  assert.equal(differs(template, project), false);
  assert.equal(read(scaffold + "governance.dependencies.yaml"), read("templates/governance.dependencies.yaml"));
});

test("skills:install writes only Claude Code skills and skips stack-conflicting NestJS skills", () => {
  const script = JSON.parse(read(scaffold + "package.json")).scripts["skills:install"];
  const steps = script.split(" && ");
  for (const step of steps.filter((s) => s.startsWith("npx -y skills@")))
    assert.match(step, /-a claude-code --copy -y$/, step);
  assert.match(script, /@nestjs\/skills@[\d.]+ add .* --agent claude$/);
  assert.doesNotMatch(script, /nestjs-auth|nestjs-data|skills@latest| install /);
  const manifest = parse(read(scaffold + "governance.dependencies.yaml"));
  const installed = new Set(script.match(/(?<=-s |add )[a-z][a-z-]+/g));
  for (const skill of manifest.skills.filter((s) => s.required === true && s.name !== "nestjs"))
    assert.ok(installed.has(skill.name), "skills:install does not install " + skill.name);
});
