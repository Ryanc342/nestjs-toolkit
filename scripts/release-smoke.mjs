import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const repo = realpathSync(fileURLToPath(new URL("../", import.meta.url)));
const configName = "governance.config.yaml";
const env = {
  ...process.env,
  CI: "true",
  NEXT_TELEMETRY_DISABLED: "1",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
};

function readTarball(args) {
  const path =
    args.length === 1 && !args[0].startsWith("-")
      ? args[0]
      : args.length === 2 && args[0] === "--tarball"
        ? args[1]
        : undefined;
  if (!path) throw new Error("Usage: node scripts/release-smoke.mjs --tarball /path/to/toolkit.tgz");
  const absolute = realpathSync(resolve(path));
  if (!absolute.endsWith(".tgz") || !statSync(absolute).isFile())
    throw new Error("Expected a .tgz file: " + absolute);
  return absolute;
}

function command(binary, args, cwd, expected = 0, overrides = {}) {
  const result = spawnSync(binary, args, {
    cwd,
    env: { ...env, ...overrides },
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== expected) {
    throw new Error(
      `${basename(binary)} ${args.join(" ")} expected exit ${expected}, received ${result.signal || result.status}\n${result.stdout.slice(-12000)}\n${result.stderr.slice(-4000)}`,
    );
  }
  return result.stdout;
}

function validateContents(consumer) {
  const pkg = join(consumer, "node_modules", "nestjs-nextjs-ai-toolkit");
  const read = (file) => readFileSync(join(pkg, file), "utf8");
  for (const file of [
    "README.md",
    "docs/CLI.md",
    "docs/CI.md",
    "docs/COVERAGE.md",
    "templates/governance-ci.yml",
    "templates/CLAUDE.md",
    "templates/governance.dependencies.yaml",
    "templates/scaffold/README.md",
    "templates/scaffold/CLAUDE.md",
    "templates/scaffold/gitignore",
    "templates/scaffold/pnpm-lock.yaml",
    "templates/scaffold/.github/workflows/ci.yml",
    "templates/scaffold/apps/api/.env.example",
    "templates/scaffold/apps/api/prisma/schema.prisma",
    "templates/scaffold/apps/web/.env.example",
    "skills/fullstack-governance/SKILL.md",
    "skills/page-design/SKILL.md",
    "skills/codebase-audit/SKILL.md",
    "docs/SKILLS.md",
    "docs/PAGE-DESIGN.md",
    "docs/CODEBASE-AUDIT.md",
  ]) {
    assert.ok(read(file).trim(), "Empty packaged file: " + file);
  }
  assert.equal(existsSync(join(pkg, "templates", "AGENTS.md")), false, "Codex template must not ship");
  const { rules } = JSON.parse(read("policies/catalog.json"));
  const referenceNames = {
    ARC: "architecture",
    BUS: "business-logic",
    API: "api-contract",
    INT: "feature-integration",
  };
  assert.equal(rules.length, 48);
  for (const [prefix, name] of Object.entries(referenceNames)) {
    const path = "skills/fullstack-governance/references/" + name + ".md";
    const text = read(path);
    for (let number = 1; number <= 12; number++) {
      const id = prefix + "-" + String(number).padStart(2, "0");
      assert.equal(rules.find((rule) => rule.id === id)?.reference, path, "Catalog reference for " + id);
      assert.ok(text.includes("| " + id + " |"), "Packaged reference lacks " + id);
    }
  }
  return JSON.parse(read("package.json")).version;
}

function smoke(tarball, temp) {
  const consumer = join(temp, "consumer");
  const fixture = join(temp, "fixture");
  mkdirSync(consumer);
  writeFileSync(
    join(consumer, "package.json"),
    JSON.stringify({ name: "governance-release-consumer", private: true }),
  );
  console.log("Installing " + basename(tarball) + " into an empty consumer");
  command("npm", ["install", "--save-dev", "--no-audit", "--no-fund", tarball], consumer);
  const version = validateContents(consumer);
  const executable = join(consumer, "node_modules", ".bin", "governance");
  assert.equal(command(executable, ["--version"], consumer).trim(), version);
  const activate = (...args) => JSON.parse(command(executable, ["skills", "--json", ...args], consumer));
  const states = (state) => Array(3).fill(state);
  assert.deepEqual(activate().skills.map(s => s.state), states("available"));
  assert.equal(existsSync(join(consumer, ".agents")), false);
  assert.equal(existsSync(join(consumer, ".claude")), false);
  assert.deepEqual(activate("--write").skills.map(s => s.state), states("active"));
  assert.equal(existsSync(join(consumer, ".agents")), false);
  command("npm", ["ci", "--include=dev", "--no-audit", "--no-fund"], consumer);
  for (const entry of activate().skills) {
    assert.equal(entry.state, "active");
    const canonical = join(consumer, "node_modules", "nestjs-nextjs-ai-toolkit", "skills", entry.name);
    assert.equal(realpathSync(join(consumer, entry.path)), realpathSync(canonical));
    assert.ok(readFileSync(join(consumer, entry.path, "SKILL.md"), "utf8").includes("name: " + entry.name));
  }
  console.log("Installed and reinstalled CLI, three Claude Code project skills, references, workflow and 48 catalog rules verified");

  const ignore = new Set([".git", "node_modules", "dist", ".next", ".governance", "next-env.d.ts"]);
  cpSync(join(repo, "evals", "fixture"), fixture, {
    recursive: true,
    filter: (path) => !ignore.has(basename(path)) && !path.endsWith(".tsbuildinfo"),
  });
  console.log("Installing the separate fixture from its lockfile");
  command("npm", ["ci", "--include=dev", "--no-audit", "--no-fund"], fixture);
  const git = (...args) => command("git", args, fixture).trim();
  git("init", "-q");
  const govern = (expected, ...args) => {
    let text;
    try {
      text = command(executable, [...args, "--json", "--root", fixture], consumer, expected);
    } catch (error) {
      console.error("Fixture changes at failure:\n" + git("status", "--short", "--untracked-files=all"));
      throw error;
    }
    const report = JSON.parse(text);
    assert.equal(report.exitCode, expected);
    console.log("  " + args.join(" ") + " => " + report.status + " (" + expected + ")");
    return report;
  };

  const profile = govern(0, "detect");
  assert.deepEqual(profile.facts.packageManager.values, ["npm"]);
  assert.deepEqual(profile.facts.router.values, ["App Router"]);
  const configPath = join(fixture, configName);
  const preview = govern(0, "init", "--dry-run");
  assert.equal(existsSync(configPath), false);
  const config = govern(0, "init", "--write").config;
  assert.deepEqual(config, preview.config);
  for (const name of ["compile", "test", "build:web"]) {
    assert.ok(
      config.checks.some((c) => c.command.join(" ") === "npm run " + name),
      "Missing fixture command " + name,
    );
  }
  git("add", ".");
  git(
    "-c",
    "user.name=Release smoke",
    "-c",
    "user.email=release-smoke@example.invalid",
    "-c",
    "core.hooksPath=/dev/null",
    "commit",
    "-qm",
    "Fixture with reviewed configuration",
  );
  const base = git("rev-parse", "HEAD");
  govern(0, "doctor");
  govern(0, "check");

  // Reproduce the workflow's installed binary location inside this disposable checkout.
  const packageDir = join(consumer, "node_modules", "nestjs-nextjs-ai-toolkit");
  const { parse } = createRequire(join(packageDir, "package.json"))("yaml");
  const workflow = parse(readFileSync(join(packageDir, "templates/governance-ci.yml"), "utf8"));
  const verification = workflow.jobs.verify.steps.find((step) => step.id === "verification");
  const runnerTemp = join(temp, "runner temp");
  mkdirSync(runnerTemp);
  symlinkSync(executable, join(fixture, "node_modules/.bin/governance"));
  function runPrWorkflow(expected) {
    const reportPath = join(runnerTemp, "governance-verify.json");
    rmSync(reportPath, { force: true });
    command("bash", ["-c", verification.run], fixture, expected, {
      GITHUB_EVENT_NAME: "pull_request",
      PR_BASE_SHA: base,
      RUNNER_TEMP: runnerTemp,
    });
    const report = JSON.parse(readFileSync(reportPath, "utf8"));
    assert.equal(report.exitCode, expected);
    assert.equal(report.base, base);
    assert.equal(report.baseCommit, base);
    console.log(
      "  Installed CI workflow shell (simulated PR) => " + report.status + " (" + expected + ")",
    );
    return report;
  }
  assert.equal(runPrWorkflow(0).status, "PASS");

  const contract = join(fixture, "contracts", "work-order.ts");
  appendFileSync(contract, "\n// Release smoke impact probe.\n");
  const impact = govern(0, "impact", "--base", "HEAD");
  assert.deepEqual(impact.changed, ["contracts/work-order.ts"]);
  for (const path of [
    "api/orders/orders.service.ts",
    "integrations/dispatch-export.ts",
    "web/app/orders/[id]/page.tsx",
  ]) {
    assert.ok(impact.consumers.includes(path), "Impact omitted " + path);
  }
  const full = govern(0, "verify", "--base", "HEAD", "--save");
  assert.equal(full.baseCommit, base);
  assert.equal(full.fingerprint.digest, full.startingDigest);
  for (const check of config.checks) {
    assert.ok(
      full.results.some((r) => r.id === check.id && r.exit === 0),
      "Missing execution evidence for " + check.id,
    );
  }
  assert.deepEqual(
    JSON.parse(readFileSync(join(fixture, ".governance/reports/last.json"), "utf8")).results,
    full.results,
  );
  govern(0, "verify", "--base", "HEAD", "--fresh");

  const edge = 'export { OrdersService } from "../api/orders/orders.service";\n';
  const first = "web/release-probe.ts";
  const second = "web/another-probe.ts";
  writeFileSync(join(fixture, first), edge);
  govern(3, "verify", "--base", "HEAD", "--fresh");
  const violation = govern(1, "check");
  assert.ok(
    violation.results
      .flatMap((r) => r.findings ?? [])
      .some((f) => f.rule === "ARC-03" && f.file === first),
  );
  const ciFailure = runPrWorkflow(1);
  assert.ok(
    ciFailure.results
      .flatMap((r) => r.findings ?? [])
      .some((f) => f.rule === "ARC-03" && f.file === first),
  );
  assert.equal(govern(0, "baseline", "show").exists, false);
  const historical = govern(0, "baseline", "create").entries;
  assert.equal(historical.length, 1);
  assert.ok(
    govern(0, "check")
      .results.flatMap((r) => r.accepted ?? [])
      .some((f) => f.file === first),
  );
  writeFileSync(join(fixture, second), edge);
  assert.deepEqual(govern(0, "baseline", "shrink").entries, historical);
  govern(1, "check");
  rmSync(join(fixture, first));
  assert.deepEqual(govern(0, "baseline", "shrink").entries, []);
  const remaining = govern(1, "check");
  assert.ok(remaining.results.flatMap((r) => r.findings ?? []).some((f) => f.file === second));
  rmSync(join(fixture, second));
  govern(0, "check");

  writeFileSync(configPath, "version: invalid\n");
  govern(2, "doctor");
  writeFileSync(configPath, JSON.stringify({ ...config, checks: [] }));
  const incomplete = govern(3, "verify");
  assert.ok(incomplete.results.some((r) => r.id === "project-commands" && r.status === "UNVERIFIED"));
}

try {
  const tarball = readTarball(process.argv.slice(2));
  const preferred = realpathSync(tmpdir());
  const relation = relative(repo, preferred);
  const outsideRepo = relation === ".." || relation.startsWith(".." + sep) || isAbsolute(relation);
  const temp = mkdtempSync(join(outsideRepo ? preferred : "/tmp", "governance-release-"));
  try {
    smoke(tarball, temp);
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
  }
  console.log("Release smoke passed. Removed temporary consumer, fixture and dependencies.");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
