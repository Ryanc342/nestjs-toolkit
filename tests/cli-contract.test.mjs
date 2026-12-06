import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

test("verify surfaces schema breaks and generated drift independently of historical architecture exceptions", (t) => {
  const root = mkdtempSync(join(tmpdir(), "governance-api-project-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = (name) => join(root, name);
  const write = (name, value) =>
    writeFileSync(path(name), typeof value === "string" ? value : JSON.stringify(value));
  for (const dir of ["api", "generated", "scripts"]) mkdirSync(path(dir));
  write("api/order.ts", "export const order = 1;\n");
  const schema = {
    openapi: "3.1.0",
    info: { title: "Orders", version: "1" },
    paths: {
      "/orders": { get: { operationId: "listOrders", responses: { 200: { description: "OK" } } } },
    },
  };
  write("current.json", schema);
  write("released.json", schema);
  write(
    "scripts/build.cjs",
    [
      "const fs = require('node:fs');",
      "fs.mkdirSync('generated', {recursive:true});",
      "fs.writeFileSync('generated/paths.txt', Object.keys(JSON.parse(fs.readFileSync('current.json')).paths).join('\\n'));",
    ].join("\n"),
  );
  write("generated/paths.txt", "/orders");
  write("governance.config.yaml", {
    version: 1,
    checks: [
      { id: "smoke", cwd: ".", command: [process.execPath, "-e", "process.exit(0)"], phase: "full" },
    ],
    architecture: { roots: ["api"], boundaries: [], cycles: true },
    contracts: {
      schema: "current.json",
      baseSchema: "released.json",
      generatedFiles: ["generated/paths.txt"],
      generator: {
        command: [process.execPath, "scripts/build.cjs"],
        inputs: ["current.json", "scripts"],
      },
    },
  });
  function run(...args) {
    const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
    const result = spawnSync(process.execPath, [cli, ...args, "--root", root, "--json"], {
      encoding: "utf8",
    });
    return { rc: result.status, report: JSON.parse(result.stdout) };
  }
  assert.equal(run("doctor").rc, 0);
  assert.equal(run("verify").rc, 0);
  assert.equal(run("baseline", "create").rc, 0);
  const renamed = structuredClone(schema);
  renamed.paths["/work-orders"] = renamed.paths["/orders"];
  delete renamed.paths["/orders"];
  write("current.json", renamed);
  const changed = run("check");
  assert.equal(changed.rc, 1);
  const contracts = changed.report.results.find((item) => item.id === "contracts");
  assert.deepEqual([...new Set(contracts.findings.map((f) => f.rule))].sort(), ["API-11", "API-12"]);
  assert.deepEqual(contracts.accepted, []);
  assert.equal(readFileSync(path("generated/paths.txt"), "utf8"), "/orders");
});
