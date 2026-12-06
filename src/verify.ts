import { spawn } from "node:child_process";
import {
  existsSync,
  readFileSync,
  openSync,
  closeSync,
  unlinkSync,
  mkdirSync,
  lstatSync,
  statSync,
  readdirSync,
} from "node:fs";
import path from "node:path";
import { analyzeArchitecture } from "./architecture.js";
import { analyzeContracts } from "./contracts.js";
import {
  BASELINE,
  REPORT,
  baselineEligible,
  findingKey,
  inside,
  missingTool,
  readBaseline,
  readConfig,
  writeAtomic,
} from "./policy.js";
import { changeSet, fingerprint, policyChanges } from "./workspace.js";
import type { Check, Config, Finding } from "./types.js";
import { dependencyResults } from "./dependencies.js";

export const VERSION = "0.4.0";
type Status = "PASS" | "FAIL" | "ERROR" | "UNVERIFIED" | "N/A";
export type Result = {
  id: string;
  status: Status;
  detail?: string;
  cwd?: string;
  command?: string[];
  exit?: number | null;
  durationMs?: number;
  output?: string;
  findings?: Finding[];
  accepted?: Finding[];
  limitations?: string[];
};
const statusCodes: Record<Status, number> = { PASS: 0, FAIL: 1, ERROR: 2, UNVERIFIED: 3, "N/A": 0 };
export function summary(results: Result[]) {
  const status =
    (["ERROR", "FAIL", "UNVERIFIED", "PASS"] as const).find((s) =>
      results.some((r) => r.status === s),
    ) ?? "PASS";
  return { status, exitCode: statusCodes[status] };
}
async function execCheck(
  root: string,
  check: Check,
  timeout: number,
  cancellation: AbortSignal,
): Promise<Result> {
  const meta = { id: check.id, cwd: check.cwd, command: check.command };
  const unavailable = missingTool(root, check);
  if (unavailable) return { ...meta, status: "ERROR", detail: unavailable };
  const started = Date.now();
  const [bin, ...args] = check.command;
  return new Promise<Result>((resolve) => {
    const grouped = process.platform !== "win32";
    const child = spawn(bin, args, {
      cwd: inside(root, check.cwd),
      detached: grouped,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        CI: "true",
        NEXT_TELEMETRY_DISABLED: "1",
        FULLSTACK_GOVERNANCE_RUNNING: "1",
      },
    });
    let tail = Buffer.alloc(0);
    const capture = (chunk: Buffer) => {
      tail = Buffer.concat([tail, chunk.subarray(-8000)]).subarray(-8000);
    };
    child.stdout.on("data", capture);
    child.stderr.on("data", capture);
    let problem = "";
    function terminate() {
      if (!child.pid) return;
      try {
        process.kill(grouped ? -child.pid : child.pid, "SIGKILL");
      } catch {
        /* process has exited */
      }
    }
    const timer = setTimeout(() => {
      problem = "Command timed out after " + timeout + " s";
      terminate();
    }, timeout * 1000);
    const interrupted = () => {
      problem = "Check interrupted";
      terminate();
    };
    cancellation.addEventListener("abort", interrupted, { once: true });
    child.on("error", (e) => {
      problem = e.message;
    });
    child.once("close", (code, signal) => {
      clearTimeout(timer);
      cancellation.removeEventListener("abort", interrupted);
      const status: Status =
        problem || signal || code === null || code === 126 || code === 127
          ? "ERROR"
          : code === 0
            ? "PASS"
            : "FAIL";
      resolve({
        ...meta,
        status,
        exit: code,
        durationMs: Date.now() - started,
        output: tail.toString("utf8").trim(),
        ...(problem || signal ? { detail: problem || String(signal) } : {}),
      });
    });
  });
}
function inspect(
  id: string,
  fn: () => { findings: Finding[]; limitations: string[] },
  baseline: Set<string>,
): Result {
  try {
    const { findings, limitations } = fn();
    const tolerated = (x: Finding) => baselineEligible(x) && baseline.has(findingKey(x));
    const fresh = findings.filter((f) => !tolerated(f));
    return {
      id,
      status: fresh.length ? "FAIL" : limitations.length ? "UNVERIFIED" : "PASS",
      findings: fresh,
      accepted: findings.filter(tolerated),
      limitations,
    };
  } catch (e) {
    return { id, status: "ERROR", detail: String(e) };
  }
}
export async function runChecks(
  root: string,
  cfg: Config,
  mode: "check" | "verify",
  timeout: number,
  base?: string,
) {
  const before = fingerprint(root, cfg);
  const baseline = readBaseline(root);
  const accepted = new Set(baseline);
  const results: Result[] = [];
  if (cfg.architecture.cycles || cfg.architecture.boundaries.length)
    results.push(inspect("architecture", () => analyzeArchitecture(root, cfg.architecture), accepted));
  else
    results.push({
      id: "architecture",
      status: "N/A",
      detail: "No cycle check or import boundary configured.",
    });
  if (cfg.contracts)
    results.push(inspect("contracts", () => analyzeContracts(root, cfg.contracts!), accepted));
  else
    results.push({
      id: "contracts",
      status: "N/A",
      detail: "No built-in OpenAPI or regeneration comparison configured.",
    });
  const scripts = cfg.checks.filter((c) => mode === "verify" || c.phase === "quick");
  if (mode === "verify" && !scripts.length)
    results.push({
      id: "project-commands",
      status: "UNVERIFIED",
      detail: "Full verification requires at least one declared project command.",
    });
  else if (!scripts.length && results.every((r) => r.status === "N/A"))
    results.push({ id: "coverage", status: "UNVERIFIED", detail: "No quick checks configured." });
  let baseCommit: string | null = null;
  if (base) {
    const changes = changeSet(root, base);
    baseCommit = changes.base;
    results.push(
      inspect(
        "policy-review",
        () => ({
          findings: policyChanges(root, changes.base!, cfg, baseline, changes.changed),
          limitations: [],
        }),
        new Set(),
      ),
    );
  }
  const cancellation = new AbortController();
  const cancel = () => cancellation.abort();
  process.on("SIGTERM", cancel);
  process.on("SIGINT", cancel);
  try {
    for (const script of scripts) {
      if (cancellation.signal.aborted) break;
      results.push(await execCheck(root, script, timeout, cancellation.signal));
    }
  } finally {
    process.off("SIGTERM", cancel);
    process.off("SIGINT", cancel);
  }
  const after = fingerprint(root, cfg);
  if (after.digest !== before.digest)
    results.push({
      id: "freshness",
      status: "UNVERIFIED",
      detail: "Project inputs changed during verification. Review the diff and rerun.",
    });
  return {
    toolkitVersion: VERSION,
    runtime: process.version,
    platform: process.platform,
    command: mode,
    createdAt: new Date().toISOString(),
    ...summary(results),
    fingerprint: after,
    startingDigest: before.digest,
    base: base ?? null,
    baseCommit,
    results,
    semanticReview: "UNVERIFIED",
  };
}
export function freshReport(root: string, base?: string) {
  const file = inside(root, REPORT);
  if (!existsSync(file)) return { status: "UNVERIFIED", exitCode: 3, detail: "No saved verify report." };
  const saved = JSON.parse(readFileSync(file, "utf8"));
  if (
    saved?.command !== "verify" ||
    !Array.isArray(saved.results) ||
    !saved.results.length ||
    !saved.fingerprint?.digest ||
    !saved.results.every((r: Result) => r && Object.hasOwn(statusCodes, r.status))
  )
    throw new Error("Invalid saved verification report");
  const { status, exitCode } = summary(saved.results);
  if (status !== saved.status || exitCode !== saved.exitCode)
    throw new Error("Inconsistent saved verification status");
  if (
    saved.runtime !== process.version ||
    saved.platform !== process.platform ||
    saved.toolkitVersion !== VERSION ||
    saved.startingDigest !== saved.fingerprint.digest ||
    saved.fingerprint.digest !== fingerprint(root, readConfig(root)).digest ||
    (base !== undefined && saved.base !== base)
  )
    return {
      status: "UNVERIFIED",
      exitCode: 3,
      detail: "Saved verification is stale or refers to a different comparison.",
    };
  if (saved.base) {
    const now = changeSet(root, saved.base).base;
    if (now !== saved.baseCommit)
      return { status: "UNVERIFIED", exitCode: 3, detail: "Compared base revision has changed." };
  }
  return {
    status,
    exitCode,
    detail: "Saved local evidence matches the current inputs.",
    verifiedAt: saved.createdAt,
    fingerprint: saved.fingerprint,
  };
}
function generatorSetup(root: string, cfg: Config): Result[] {
  const generator = cfg.contracts?.generator;
  if (!generator) return [];
  const cwd = generator.cwd ?? ".";
  const command: Check = { id: "generator", phase: "full", cwd, command: generator.command };
  const detail = missingTool(root, command);
  const results: Result[] = [
    { id: command.id, cwd, command: command.command, status: detail ? "ERROR" : "PASS", detail },
  ];
  const error = (message: string) => {
    results.push({ id: "generator-files", status: "ERROR", detail: message });
  };
  const outputs = new Set<string>();
  for (const name of cfg.contracts?.generatedFiles ?? []) {
    const file = inside(root, name);
    if (!statSync(file, { throwIfNoEntry: false })?.isFile())
      error("Expected a regular generated file: " + name);
    if (outputs.has(file)) error("Duplicate generated file: " + name);
    outputs.add(file);
  }
  if (!generator.inputs.length) error("The generator requires at least one input.");
  const inputs = generator.inputs.map((name) => inside(root, name));
  const visited = new Set<string>();
  for (const input of inputs) {
    if (input === root) {
      error("Generator inputs must be files or directories beneath the project root.");
      continue;
    }
    if (!lstatSync(input, { throwIfNoEntry: false })) {
      error("Missing generator input: " + path.relative(root, input));
      continue;
    }
    const pending = [input];
    while (pending.length) {
      const file = pending.pop()!;
      if (visited.has(file) || outputs.has(file)) continue;
      visited.add(file);
      const stat = lstatSync(file);
      if (stat.isDirectory()) {
        for (const name of readdirSync(file)) pending.push(path.join(file, name));
      } else if (!stat.isFile()) {
        error("Generator input must be a regular file or directory: " + path.relative(root, file));
      }
    }
  }
  // A project-relative binary can run in the staged cwd only if an input copied it.
  const binary = command.command[0];
  if (!path.isAbsolute(binary) && binary.includes(path.sep)) {
    const localBinary = path.resolve(root, cwd, binary);
    if (!visited.has(localBinary))
      error("Relative generator executable is missing from the staged inputs: " + binary);
  }
  return results;
}
export function doctor(root: string, cfg: Config) {
  const results: Result[] = cfg.checks.map((c) => {
    let detail = missingTool(root, c);
    const pm = path.basename(c.command[0]);
    if (
      !detail &&
      ["npm", "pnpm", "yarn", "bun"].includes(pm) &&
      c.command[1] === "run" &&
      c.command[2]
    ) {
      const file = inside(root, path.join(c.cwd, "package.json"));
      if (
        !existsSync(file) ||
        typeof JSON.parse(readFileSync(file, "utf8")).scripts?.[c.command[2]] !== "string"
      )
        detail = "Package script is unavailable: " + c.command[2];
    }
    return { id: c.id, status: detail ? "ERROR" : "PASS", cwd: c.cwd, command: c.command, detail };
  });
  for (const p of [
    ...cfg.architecture.roots,
    ...cfg.architecture.boundaries.flatMap((b) => [b.from, b.forbid]),
  ]) {
    if (!existsSync(inside(root, p)))
      results.push({ id: "configuration", status: "ERROR", detail: "Missing configured path: " + p });
  }
  for (const name of [cfg.contracts?.schema, cfg.contracts?.baseSchema]) {
    if (name && !statSync(inside(root, name), { throwIfNoEntry: false })?.isFile())
      results.push({
        id: "configuration",
        status: "ERROR",
        detail: "Expected a regular schema file: " + name,
      });
  }
  results.push(...generatorSetup(root, cfg));
  if (!cfg.checks.length)
    results.push({
      id: "project-commands",
      status: "UNVERIFIED",
      detail: "No project commands declared.",
    });
  results.push(...dependencyResults(root));
  readBaseline(root);
  return { command: "doctor", ...summary(results), results };
}
export function manageBaseline(root: string, config: Config, action: string) {
  const current = readBaseline(root);
  if (action === "show")
    return { status: "PASS", exitCode: 0, entries: current, exists: existsSync(inside(root, BASELINE)) };
  const file = inside(root, BASELINE);
  mkdirSync(path.dirname(file), { recursive: true });
  const lock = inside(root, BASELINE + ".lock");
  const fd = openSync(lock, "wx", 0o600);
  try {
    const previous = readBaseline(root);
    if (action === "create" && existsSync(file))
      throw new Error("Baseline exists; it cannot be expanded with create.");
    if (action === "shrink" && !existsSync(file)) throw new Error("No baseline to shrink");
    const analysis = analyzeArchitecture(root, config.architecture);
    if (analysis.limitations.length)
      return {
        status: "UNVERIFIED",
        exitCode: 3,
        limitations: analysis.limitations,
        detail: "Incomplete scan; baseline not written.",
      };
    const allowed = new Set(analysis.findings.filter(baselineEligible).map(findingKey));
    const entries = action === "create" ? [...allowed].sort() : previous.filter((e) => allowed.has(e));
    writeAtomic(
      root,
      BASELINE,
      JSON.stringify({ version: 1, entries }, null, 2) + "\n",
      action === "create",
    );
    return {
      status: "PASS",
      exitCode: 0,
      action,
      entries,
      removed: previous.length - previous.filter((e) => allowed.has(e)).length,
    };
  } finally {
    closeSync(fd);
    unlinkSync(lock);
  }
}
