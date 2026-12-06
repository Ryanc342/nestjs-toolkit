import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { analyzeArchitecture, impacted } from "../dist/architecture.js";

const fixture = fileURLToPath(new URL("../evals/fixture/", import.meta.url));
const defaults = { roots: ["."], boundaries: [], cycles: true };

function project(t, files) {
  const root = mkdtempSync(join(tmpdir(), "governance-architecture-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, code] of Object.entries(files)) {
    const dest = join(root, path);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, code);
  }
  return root;
}

test("fixture contract impact includes the API, UI and integration consumers", () => {
  const analysis = analyzeArchitecture(fixture, {
    ...defaults,
    roots: ["api", "web", "contracts", "integrations"],
    boundaries: [{ from: "web", forbid: "api" }],
  });
  assert.deepEqual(analysis.findings, []);
  assert.deepEqual(analysis.limitations, []);
  const consumers = impacted(analysis.edges, ["contracts/work-order.ts"]);
  for (const consumer of [
    "api/orders/orders.service.ts",
    "api/main.ts",
    "web/app/orders/[id]/page.tsx",
    "integrations/dispatch-export.ts",
  ]) {
    assert.ok(consumers.includes(consumer), consumer);
  }
  assert.ok(analysis.edges.some((e) => e.to === "web/app/style.css"));
});

test("nearest tsconfig and inherited aliases resolve barrel and directory imports; boundaries respect path segments", (t) => {
  const root = project(t, {
    "tsconfig.json": '{"compilerOptions":{"paths":{"@private/*":["./wrong/*"]}}}',
    "base.json": '{"compilerOptions":{"baseUrl":".","paths":{"@private/*":["server/*"]}}}',
    "web/tsconfig.json": '{"extends":"../base.json"}',
    "web/app.ts": 'import { x } from "./barrel"; import "./allowed";',
    "web/barrel/index.ts": 'export { x } from "@private/internal";',
    "web/allowed.ts": 'import "../server-public";',
    "web-old/app.ts": 'import "../server/internal";',
    "server/internal/index.ts": "export const x = 1;",
    "server-public/index.ts": "export {};",
  });
  const config = { ...defaults, boundaries: [{ from: "web", forbid: "server" }] };
  const result = analyzeArchitecture(root, config);
  assert.deepEqual(result.limitations, []);
  assert.deepEqual(
    result.findings.map(({ rule, file, subject }) => [rule, file, subject]),
    [["ARC-03", "web/barrel/index.ts", "server/internal/index.ts"]],
  );
  assert.deepEqual(impacted(result.edges, ["server/internal/index.ts"]), [
    "web-old/app.ts",
    "web/app.ts",
    "web/barrel/index.ts",
  ]);
  assert.equal(
    analyzeArchitecture(root, {
      ...config,
      boundaries: [{ from: "web/app.ts", forbid: "web/allowed.ts" }],
    }).findings.length,
    1,
  );
});

test("runtime cycle reports each cyclic edge with a return path and retains type edges only for impact", (t) => {
  const root = project(t, {
    "a.ts": 'import c = require("./c"); export const a = c;',
    "c.ts": 'export * from "./b"; export type { Shape } from "./shape";',
    "b.ts": 'void import("./a.js"); export const b = 1;',
    "shape.ts": 'import { type X } from "./c"; export type Shape = X;',
    "other.ts": 'type T = import("./shape").Shape;',
  });
  const result = analyzeArchitecture(root, defaults);
  assert.deepEqual(result.limitations, []);
  assert.deepEqual(
    result.findings.map(({ rule, file, subject }) => [rule, file, subject]),
    [
      ["ARC-04", "a.ts", "c.ts"],
      ["ARC-04", "b.ts", "a.ts"],
      ["ARC-04", "c.ts", "b.ts"],
    ],
  );
  for (const finding of result.findings) {
    for (const file of ["a.ts", "b.ts", "c.ts"]) assert.ok(finding.message.includes(file));
  }
  assert.deepEqual(impacted(result.edges, ["shape.ts"]), ["a.ts", "b.ts", "c.ts", "other.ts"]);
  assert.deepEqual(analyzeArchitecture(root, { ...defaults, cycles: false }).findings, []);
});

test("missing imports, computed imports, syntax errors, and malformed tsconfig report incomplete coverage", (t) => {
  const root = project(t, {
    "src/tsconfig.json": '{"compilerOptions":{"target":"typo"}}',
    "src/app.ts": 'import "./missing"; void import(name); const broken = ;',
  });
  const { limitations } = analyzeArchitecture(root, defaults);
  for (const evidence of [
    /tsconfig\.json/i,
    /missing/i,
    /non.literal|computed|dynamic/i,
    /syntax|parse|expression expected/i,
  ]) {
    assert.ok(
      limitations.some((x) => evidence.test(x)),
      JSON.stringify(limitations),
    );
  }
});

test("empty or out-of-project roots and invalid boundary paths are incomplete; dependencies are excluded", (t) => {
  const root = project(t, {
    "node_modules/vendor/index.ts": "require(foo);",
    "empty/README.md": "# empty",
    "src/a.ts": "export {};",
  });
  const other = project(t, { "a.ts": "require(secret);" });
  symlinkSync(other, join(root, "linked"));
  for (const roots of [[], ["missing"], ["empty"], ["../unsafe"], ["linked"], ["node_modules"]]) {
    assert.ok(analyzeArchitecture(root, { ...defaults, roots }).limitations.length, String(roots));
  }
  for (const path of ["../escape", "", "/absolute", "linked"]) {
    assert.ok(
      analyzeArchitecture(root, {
        ...defaults,
        roots: ["src"],
        boundaries: [{ from: "src", forbid: path }],
      }).limitations.length,
      path,
    );
  }
  assert.deepEqual(analyzeArchitecture(root, { ...defaults, roots: ["src"] }).limitations, []);
});

test("NodeNext package imports choose the local target for each usage mode", (t) => {
  const root = project(t, {
    "package.json": JSON.stringify({
      type: "module",
      imports: { "#impl": { import: "./impl.mjs", require: "./impl.cjs" } },
    }),
    "tsconfig.json": '{"compilerOptions":{"module":"nodenext","moduleResolution":"nodenext"}}',
    "src/consumer.ts": 'import "#impl"; require("#impl");',
    "impl.mts": "export {};",
    "impl.cts": "export {};",
  });
  const result = analyzeArchitecture(root, { ...defaults, roots: ["src"] });
  assert.deepEqual(result.limitations, []);
  assert.deepEqual(result.edges, [
    { from: "src/consumer.ts", to: "impl.cts" },
    { from: "src/consumer.ts", to: "impl.mts" },
  ]);
});

test("missing baseUrl-local imports are reported and installed dependencies remain external under a fallback alias", (t) => {
  const root = project(t, {
    "tsconfig.json":
      '{"compilerOptions":{"moduleResolution":"node","baseUrl":"./src","paths":{"*":["types/*"]}}}',
    "src/app.ts": 'import "vendor"; import "widgets/missing";',
    "src/widgets/valid.ts": "export {};",
    "node_modules/vendor/index.d.ts": "export {};",
  });
  const config = { ...defaults, roots: ["src"] };
  const warned = analyzeArchitecture(root, config).limitations;
  assert.ok(warned.some((s) => s.includes("widgets/missing")));
  assert.ok(warned.every((s) => !s.includes('"vendor"')));
  writeFileSync(
    join(root, "tsconfig.json"),
    '{"compilerOptions":{"moduleResolution":"node","baseUrl":"./src"}}',
  );
  assert.ok(analyzeArchitecture(root, config).limitations.some((s) => s.includes("widgets/missing")));
});
test("a declared boundary is checked even when its source is outside the generic roots", () => {
  const result = analyzeArchitecture(fixture, {
    roots: ["contracts"],
    cycles: false,
    boundaries: [{ from: "api/app.ts", forbid: "api/orders/orders.module.ts" }],
  });
  assert.ok(
    result.findings.some(
      (f) =>
        f.rule === "ARC-03" && f.file === "api/app.ts" && f.subject === "api/orders/orders.module.ts",
    ),
  );
});
