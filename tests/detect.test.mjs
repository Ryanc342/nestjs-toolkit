import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { detect, suggest } from "../dist/detect.js";

function project(t, files) {
  const root = mkdtempSync(join(tmpdir(), "governance-profile-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), typeof body === "string" ? body : JSON.stringify(body));
  }
  return root;
}

test("reads a mixed single-manifest app without inferring a UI vendor or a database", () => {
  const profile = detect(fileURLToPath(new URL("../evals/fixture", import.meta.url)));
  const { facts } = profile;
  assert.deepEqual(facts.packageManager.values, ["npm"]);
  assert.deepEqual(facts.nextVersion.values, ["16.5.0"]);
  assert.deepEqual(facts.nestVersion.values, ["11.2.12"]);
  assert.deepEqual(facts.router.values, ["App Router"]);
  assert.ok(facts.ui.values.includes("local UI components"));
  assert.equal(
    facts.ui.values.some((v) => /shadcn/i.test(v)),
    false,
  );
  assert.equal(facts.orm.status, "UNKNOWN");
  assert.ok(facts.modules.evidence.includes("api/orders/orders.module.ts"));
  assert.ok(facts.protocol.values.includes("HTTP"));
  assert.deepEqual(suggest(profile).architecture.roots.sort(), [
    "api",
    "contracts",
    "integrations",
    "web",
  ]);
  assert.deepEqual(suggest(profile).architecture.boundaries, [{ from: "web", forbid: "api" }]);
  assert.ok(profile.checks.some((c) => c.command.join(" ") === "npm run build:web"));
  assert.ok(profile.checks.some((c) => c.command.join(" ") === "npm run test"));
});

test("workspace membership sets package context and excludes samples, undeclared packages and nested fixtures", (t) => {
  const root = project(t, {
    "package.json": { private: true, packageManager: "pnpm@10.10.0" },
    "pnpm-workspace.yaml": "packages:\n  - 'apps/*'\n  - '!apps/sample'\n",
    "apps/frontend/package.json": {
      dependencies: { next: "^15", react: "^19" },
      scripts: { lint: "eslint .", "test:e2e": "playwright test", "lint:fix": "eslint . --fix" },
    },
    "apps/frontend/src/pages/index.tsx": "export default () => null",
    "apps/frontend/src/app/page.tsx": "export default () => null",
    "apps/frontend/components.json": {
      $schema: "https://ui.shadcn.com/schema.json",
      aliases: { ui: "@/components/ui" },
    },
    "apps/sample/package.json": {
      dependencies: { next: "1", "@prisma/client": "2" },
      scripts: { test: "jest" },
    },
    "apps/frontend/test/fixtures/fake/package.json": { dependencies: { typeorm: "1" } },
    "vendor/kit/package.json": { dependencies: { "@nestjs/core": "1" }, scripts: { test: "jest" } },
    ".github/workflows/verify.yaml": "name: verify",
    ".agents/skills/custom/SKILL.md": "---\nname: custom\n---",
  });
  const { facts, checks } = detect(root);
  assert.deepEqual(facts.nextVersion.values, ["^15"]);
  assert.equal(facts.nestVersion.status, "UNKNOWN");
  assert.equal(facts.orm.status, "UNKNOWN");
  assert.deepEqual(facts.router.values.sort(), ["App Router", "Pages Router"]);
  assert.ok(facts.ui.values.includes("shadcn/ui"));
  assert.ok(facts.ci.evidence.includes(".github/workflows/verify.yaml"));
  assert.ok(facts.skills.evidence.includes(".agents/skills/custom/SKILL.md"));
  assert.deepEqual(
    checks.map((c) => [c.cwd, c.command, c.phase]),
    [
      ["apps/frontend", ["pnpm", "run", "lint"], "quick"],
      ["apps/frontend", ["pnpm", "run", "test:e2e"], "full"],
    ],
  );
});

test("unknown or conflicting package manager evidence cannot yield runnable checks", (t) => {
  for (const extra of [{}, { "yarn.lock": "", "package-lock.json": "{}" }]) {
    const root = project(t, { "package.json": { scripts: { test: "vitest run" } }, ...extra });
    const profile = detect(root);
    assert.equal(
      profile.facts.packageManager.status,
      Object.keys(extra).length ? "AMBIGUOUS" : "UNKNOWN",
    );
    assert.deepEqual(suggest(profile).checks, []);
  }
  const config = suggest(detect(project(t, {})));
  assert.deepEqual(config.architecture.roots, []);
});

test("omits placeholders, recursive scripts, indirect toolkit calls and lifecycle hooks from suggestions", (t) => {
  const root = project(t, {
    "package.json": {
      packageManager: "npm@10",
      scripts: {
        typecheck: "tsc --noEmit",
        "test:unit": "npm run test:unit",
        test: 'echo "Error: no test specified" && exit 1',
        build: "npm run gated",
        gated: "npx governance verify",
        lint: "eslint .",
        prelint: "npm run gated",
        "test:integration": "node --test integration/*.test.mjs",
        "check:contract": "node scripts/contracts.mjs",
        "check:architecture": "dependency-cruiser src",
      },
    },
    "src/main.ts": "export {}",
  });
  assert.deepEqual(
    detect(root)
      .checks.map((c) => c.command.at(-1))
      .sort(),
    ["check:architecture", "check:contract", "test:integration", "typecheck"],
  );
});

test("reports concrete migration, protocol, auth and dependency evidence without guessing policy", (t) => {
  const root = project(t, {
    "package.json": {
      dependencies: {
        "@nestjs/core": "^11",
        "@nestjs/graphql": "^13",
        "@prisma/client": "^6",
        passport: "0.7",
        "class-validator": "1",
      },
      devDependencies: { jest: "1", typescript: "^5" },
      engines: { node: ">=22" },
    },
    "prisma/migrations/001/migration.sql": "select 1;",
    "src/resolver.ts":
      'import { Resolver } from "@nestjs/graphql"; @Resolver() export class WorkResolver {}',
  });
  const { facts } = detect(root);
  assert.deepEqual(facts.nodeVersion.values, [">=22"]);
  assert.deepEqual(facts.typescriptVersion.values, ["^5"]);
  assert.ok(facts.orm.values.includes("Prisma"));
  assert.ok(facts.migrations.evidence.includes("prisma/migrations/001/migration.sql"));
  assert.ok(facts.protocol.values.includes("GraphQL"));
  assert.ok(facts.auth.evidence.some((e) => e.includes("passport")));
  assert.ok(facts.tooling.evidence.some((e) => e.includes("jest")));
});

test("explicit workspaces can keep distinct framework declarations while unrelated fixture trees remain invisible", (t) => {
  const root = project(t, {
    "package.json": { private: true, workspaces: { packages: ["apps/*"] } },
    "package-lock.json": "{}",
    "apps/a/package.json": { dependencies: { next: "14" } },
    "apps/b/package.json": { dependencies: { next: "15" } },
    "evals/fixture/package.json": { dependencies: { next: "16" } },
  });
  const { facts } = detect(root);
  assert.equal(facts.nextVersion.status, "AMBIGUOUS");
  assert.deepEqual(facts.nextVersion.values, ["14", "15"]);
  assert.ok(facts.nextVersion.evidence.some((e) => e.startsWith("apps/a/package.json")));
  assert.ok(facts.nextVersion.evidence.some((e) => e.startsWith("apps/b/package.json")));
});

test("empty projects explain the search scope and suggest a valid disabled architecture check", (t) => {
  const profile = detect(project(t, {}));
  assert.ok(profile.facts.packageManager.evidence.length > 0);
  assert.ok(profile.facts.orm.evidence.length > 0);
  assert.equal(suggest(profile).architecture.cycles, false);
});

test("a member lock cannot select a manager for the root or its sibling", (t) => {
  const root = project(t, {
    "package.json": { workspaces: ["packages/*"], scripts: { lint: "eslint ." } },
    "packages/a/package.json": { scripts: { lint: "eslint ." } },
    "packages/a/yarn.lock": "",
    "packages/b/package.json": { scripts: { lint: "eslint ." } },
  });
  assert.deepEqual(
    detect(root).checks.map((c) => c.cwd),
    ["packages/a"],
  );
});

test("CI and skill evidence remains visible in a repository without a package manifest", (t) => {
  const root = project(t, {
    ".github/workflows/ci.yaml": "name: CI",
    ".claude/skills/local/SKILL.md": "# Local",
  });
  const { facts } = detect(root);
  assert.deepEqual(facts.ci.values, [".github/workflows/ci.yaml"]);
  assert.deepEqual(facts.skills.values, ["local"]);
  assert.equal(facts.manifests.status, "UNKNOWN");
});

test("workspace Next and Nest inference uses app-specific source roots, including React-only frontend apps", (t) => {
  const root = project(t, {
    "package.json": { private: true, workspaces: ["apps/*"], dependencies: { "@nestjs/core": "^11" } },
    "apps/api/package.json": {},
    "apps/api/src/app.module.ts":
      "import { Module } from '@nestjs/common'; @Module({}) export class AppModule {}",
    "apps/web/package.json": { dependencies: { react: "^19", "react-dom": "^19" } },
    "apps/web/src/App.tsx": "export default function App(){ return <main/> }",
    "apps/next/package.json": { dependencies: { next: "^15" } },
    "apps/next/src/app/page.tsx": "export default () => null",
  });
  const config = suggest(detect(root));
  assert.deepEqual(config.architecture.roots.sort(), ["apps/api/src", "apps/next/src", "apps/web/src"]);
  assert.deepEqual(config.architecture.boundaries, [
    { from: "apps/next/src", forbid: "apps/api/src" },
    { from: "apps/web/src", forbid: "apps/api/src" },
  ]);
});

test("package-scoped checks exclude broken script references and indirect recursion with manager flags", (t) => {
  const root = project(t, {
    "package.json": {
      packageManager: "npm@10",
      workspaces: ["a"],
      scripts: {
        build: "npm run unavailable",
        lint: "npm --silent run review",
        review: "governance verify",
      },
    },
    "a/package.json": {
      dependencies: { next: "^15" },
      scripts: { test: "node --test", typecheck: "tsc --noEmit" },
    },
    "a/pages/index.tsx": "export default () => null",
  });
  const p = detect(root);
  assert.deepEqual(
    p.checks.map((c) => [c.cwd, c.command.at(-1)]),
    [
      ["a", "test"],
      ["a", "typecheck"],
    ],
  );
  assert.deepEqual(p.facts.router.values, ["Pages Router"]);
});
