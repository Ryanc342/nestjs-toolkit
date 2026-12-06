import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { doctor, runChecks } from "../dist/verify.js";

function project(t) {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "governance-verify-regression-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, "src"));
  writeFileSync(path.join(dir, "src/input.ts"), "export const n=1;");
  const cfg = {
    version: 1,
    checks: [],
    architecture: { roots: ["src"], boundaries: [], cycles: false },
  };
  return { dir, cfg };
}

const command = (id, source) => ({
  id,
  cwd: ".",
  phase: "full",
  command: [process.execPath, "-e", source],
});

test("graph discovery with no architecture rules provides no passing quick check", async (t) => {
  const { dir, cfg } = project(t);
  const result = await runChecks(dir, cfg, "check", 10);
  assert.equal(result.results.find((r) => r.id === "architecture")?.status, "N/A");
  assert.equal(result.exitCode, 3);
  cfg.architecture.cycles = true;
  assert.equal((await runChecks(dir, cfg, "check", 10)).exitCode, 0);
});

test("doctor validates generator inputs, expected outputs, workdir and executable without running them", (t) => {
  const { dir, cfg } = project(t);
  cfg.checks = [command("test", "")];
  mkdirSync(path.join(dir, "generator-cwd"));
  writeFileSync(path.join(dir, "client.txt"), "original");
  const marker = path.join(dir, "generator-cwd", "doctor-ran");
  const gen = {
    inputs: ["src/input.ts"],
    cwd: "generator-cwd",
    command: [process.execPath, "-e", 'require("fs").writeFileSync("doctor-ran","")'],
  };
  cfg.contracts = { generator: gen, generatedFiles: ["client.txt"] };
  assert.equal(doctor(dir, cfg).exitCode, 0); // the generator may use a cwd absent from its copied inputs
  assert.ok(!existsSync(marker));
  for (const [field, value] of [
    ["command", ["missing-governance-generator-for-test"]],
    ["cwd", "src/input.ts"],
    ["inputs", ["missing.txt"]],
    ["inputs", []],
  ]) {
    const original = gen[field];
    gen[field] = value;
    assert.equal(doctor(dir, cfg).exitCode, 2, field);
    gen[field] = original;
  }
  for (const output of ["missing.txt", "src"]) {
    cfg.contracts.generatedFiles = [output];
    assert.equal(doctor(dir, cfg).exitCode, 2, output);
  }
  cfg.contracts.generatedFiles = ["client.txt"];
  symlinkSync("input.ts", path.join(dir, "src/link.ts"));
  gen.inputs = ["src"];
  assert.equal(doctor(dir, cfg).exitCode, 2);
  assert.ok(!existsSync(marker));
});

test("interrupting a command stops the queue and restores original process signal listeners", async (t) => {
  const { dir, cfg } = project(t);
  const started = path.join(dir, "started"),
    next = path.join(dir, "next");
  cfg.checks = [
    command("first", 'require("fs").writeFileSync("started","");setTimeout(()=>{},10000)'),
    command("next", 'require("fs").writeFileSync("next","")'),
  ];
  const signals = ["SIGTERM", "SIGINT"];
  const counts = signals.map((signal) => process.listenerCount(signal));
  const run = runChecks(dir, cfg, "verify", 3);
  for (let i = 0; i < 100 && !existsSync(started); i++) await delay(15);
  assert.ok(existsSync(started), "the first command started");
  process.emit("SIGTERM");
  const report = await run;
  assert.equal(report.exitCode, 2);
  assert.equal(report.results.find((r) => r.id === "first")?.status, "ERROR");
  assert.ok(!existsSync(next), "subsequent project command did not run");
  assert.deepEqual(
    signals.map((signal) => process.listenerCount(signal)),
    counts,
  );
});
