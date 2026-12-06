import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { analyzeArchitecture } from "../dist/architecture.js";
import { baseImpact } from "../dist/base-impact.js";

const config = { roots: ["packages/web/src"], boundaries: [], cycles: true };
function project(t, files) {
  const root = mkdtempSync(join(tmpdir(), "governance-monorepo-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [name, data] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), typeof data === "string" ? data : JSON.stringify(data));
  }
  return root;
}
const packages = {
  "packages/web/package.json": { name: "@demo/web" },
  "packages/web/src/index.ts":
    "import '@demo/server/internal'; import 'third-party'; import '@demo/example'; import '@demo/omitted';",
  "packages/server/package.json": { name: "@demo/server", exports: "./index.ts" },
  "packages/server/index.ts": "export {};",
  "samples/example/package.json": { name: "@demo/example" },
  "packages/omitted/package.json": { name: "@demo/omitted" },
};
for (const manager of ["npm", "pnpm"]) {
  test(
    manager +
      " reports unresolved declared workspace packages outside roots without classifying external or excluded examples as local",
    (t) => {
      const manifest =
        manager === "npm"
          ? { "package.json": { workspaces: { packages: ["packages/*", "!packages/omitted"] } } }
          : {
              "package.json": {},
              "pnpm-workspace.yaml": "packages:\n  - 'packages/*'\n  - '!packages/omitted'\n",
            };
      const root = project(t, { ...packages, ...manifest });
      const result = analyzeArchitecture(root, config);
      assert.equal(result.limitations.length, 1);
      assert.match(result.limitations[0], /@demo\/server\/internal/);
    },
  );
}

test("prior graph retains pnpm workspace package identities outside sparse source roots", (t) => {
  const root = project(t, {
    ...packages,
    "package.json": {},
    "pnpm-workspace.yaml": "packages: ['packages/*', '!packages/omitted']",
  });
  const git = (...args) => execFileSync("git", ["-C", root, ...args], { stdio: "pipe" });
  git("init", "-q");
  git("add", "--all");
  git("-c", "user.email=ci@example.test", "-c", "user.name=Test", "commit", "-qm", "baseline");
  const prior = baseImpact(root, "HEAD", ["packages/server/index.ts"], config);
  assert.equal(prior.limitations.length, 1);
  assert.match(prior.limitations[0], /@demo\/server\/internal/);
});

test("verbatim inline type specifiers retain runtime loads while declaration-level import type remains erased", (t) => {
  const root = project(t, {
    "tsconfig.json": { compilerOptions: { module: "ESNext", verbatimModuleSyntax: true } },
    "src/a.ts": "import { type B } from './b'; export interface A { b: B }",
    "src/b.ts":
      "export { type A } from './a'; import type { C } from './c'; export interface B { c: C }",
    "src/c.ts": "import './b'; export interface C {}",
  });
  const { findings } = analyzeArchitecture(root, { roots: ["src"], boundaries: [], cycles: true });
  assert.deepEqual(
    findings.map((f) => [f.file, f.subject]),
    [
      ["src/a.ts", "src/b.ts"],
      ["src/b.ts", "src/a.ts"],
    ],
  );
});

test("ignores generated Next ambient declarations but still checks hand-written declarations", (t) => {
  const root = project(t, {
    "app/next-env.d.ts":
      '/// <reference types="next" />\nimport "./.next/types/routes.d.ts";\n// NOTE: This file should not be edited',
    "app/custom.d.ts": 'import "./missing-custom";',
    "other/next-env.d.ts": 'import "./missing-manual";',
  });
  const { limitations } = analyzeArchitecture(root, {
    roots: ["app", "other"],
    boundaries: [],
    cycles: false,
  });
  assert.equal(limitations.length, 2);
  assert.ok(limitations.some((message) => message.includes("missing-custom")));
  assert.ok(limitations.some((message) => message.includes("missing-manual")));
});
