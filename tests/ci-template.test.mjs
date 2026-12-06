import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { parse } from "yaml";

const template = new URL("../templates/governance-ci.yml", import.meta.url);
const report = "governance-verify.json";
const base = "d58df625252176ef6672aa91b86e482a426da9bc";

function setup(t) {
  const workflow = parse(readFileSync(template, "utf8"));
  const steps = workflow.jobs.verify.steps;
  const root = mkdtempSync(join(tmpdir(), "governance workflow "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = join(root, "checkout");
  const temp = join(root, "runner temp");
  mkdirSync(join(cwd, "node_modules/.bin"), { recursive: true });
  mkdirSync(temp);
  writeFileSync(
    join(cwd, "node_modules/.bin/governance"),
    [
      "#!/usr/bin/env bash",
      'printf "%s\\n" "$@" > "$RUNNER_TEMP/arguments.txt"',
      'printf \'{"exitCode":%s}\\n\' "$TEST_EXIT"',
      'exit "$TEST_EXIT"',
    ].join("\n") + "\n",
    { mode: 0o755 },
  );
  const step = (id, extra) =>
    spawnSync("bash", ["-c", steps.find((s) => s.id === id).run], {
      cwd,
      encoding: "utf8",
      env: { ...process.env, RUNNER_TEMP: temp, ...extra },
    });
  return { step, temp, cwd, steps, workflow };
}

for (const [event, code, args] of [
  ["push", 0, ["verify", "--json"]],
  ["pull_request", 1, ["verify", "--base", base, "--json"]],
  ["pull_request", 3, ["verify", "--base", base, "--json"]],
]) {
  test(`CI passes the ${event} arguments and preserves governance exit ${code}`, (t) => {
    const { step, temp, cwd } = setup(t);
    const result = step("verification", {
      GITHUB_EVENT_NAME: event,
      PR_BASE_SHA: base,
      TEST_EXIT: String(code),
    });
    assert.equal(result.status, code, result.stderr);
    assert.deepEqual(readFileSync(join(temp, "arguments.txt"), "utf8").trim().split("\n"), args);
    assert.equal(step("evidence").status, 0);
    assert.deepEqual(JSON.parse(readFileSync(join(temp, report), "utf8")), { exitCode: code });
    assert.equal(existsSync(join(cwd, report)), false);
  });
}

test("a PR missing its base fails and produces an explicit unavailable result", (t) => {
  const { step, temp } = setup(t);
  assert.notEqual(
    step("verification", { GITHUB_EVENT_NAME: "pull_request", PR_BASE_SHA: "", TEST_EXIT: "0" }).status,
    0,
  );
  assert.equal(existsSync(join(temp, "arguments.txt")), false);
  assert.equal(step("evidence").status, 0);
  assert.equal(JSON.parse(readFileSync(join(temp, report), "utf8")).status, "UNVERIFIED");
});

test("read-only PR CI binds the base to the event and uploads the runner-temp file after failed steps", (t) => {
  const { workflow, steps } = setup(t);
  assert.deepEqual(Object.keys(workflow.on).sort(), ["pull_request", "push"]);
  assert.deepEqual(workflow.permissions, { contents: "read" });
  const checkout = steps.find((s) => s.uses?.startsWith("actions/checkout@"));
  assert.equal(checkout.with["fetch-depth"], 0);
  assert.equal(checkout.with["persist-credentials"], false);
  assert.equal(
    steps.find((s) => s.id === "verification").env.PR_BASE_SHA,
    "${{ github.event.pull_request.base.sha }}",
  );
  assert.equal(steps.find((s) => s.id === "evidence").if, "always()");
  const upload = steps.find((s) => s.uses?.startsWith("actions/upload-artifact@"));
  assert.equal(upload.if, "always()");
  assert.equal(upload.with.path, "${{ runner.temp }}/" + report);
});
