#!/usr/bin/env node
import { existsSync, realpathSync } from "node:fs";
import { parseArgs } from "node:util";
import { stringify } from "yaml";
import { detect, suggest } from "./detect.js";
import { analyzeArchitecture, impacted } from "./architecture.js";
import { baseImpact } from "./base-impact.js";
import { CONFIG, REPORT, inside, parseConfig, readConfig, writeAtomic } from "./policy.js";
import { doctor, freshReport, manageBaseline, runChecks, VERSION } from "./verify.js";
import { DEPENDENCIES, dependenciesTemplate } from "./dependencies.js";
import { bundledSkills, type SkillAgent } from "./skills.js";
import { changeSet } from "./workspace.js";

const help = `governance ${VERSION} — NestJS + Next.js project checks

  skills [--agent agents|claude|all] [--write]
                              Preview or activate the three bundled skills for Codex and Claude Code
  detect                      Inspect project facts, evidence and available checks
  init [--dry-run | --write]   Preview a project config, or explicitly create it
  doctor                      Validate configuration, commands and their working directories
  check [--base REF]          Run quick project and configured static checks
  impact [--base REF]         Identify changed files and transitive import consumers
  verify [--base REF] [--save] Run all configured checks; optionally save local evidence
  verify --fresh              Check whether the saved evidence still matches
  baseline [show|create|shrink]  Review or explicitly maintain historical architecture findings

Global: --root DIR, --json or --format json|text, --help, --version
Checks: --timeout SEC (per project command, default 300)
Exit: 0 passed, 1 finding or failed check, 2 configuration/tool error, 3 incomplete/stale
`;
const argv = process.argv.slice(2);
function jsonRequested() {
  return argv.some(
    (v, i) => v === "--json" || v === "--format=json" || (v === "--format" && argv[i + 1] === "json"),
  );
}
type Printable = {
  status: string;
  command?: string;
  action?: string;
  detail?: string;
  yaml?: string;
  facts?: import("./types.js").ProjectProfile["facts"];
  results?: {
    id: string;
    status: string;
    detail?: string;
    command?: string[];
    cwd?: string;
    exit?: number | null;
    output?: string;
    findings?: import("./types.js").Finding[];
    accepted?: import("./types.js").Finding[];
    limitations?: string[];
  }[];
  changed?: string[];
  consumers?: string[];
  entries?: string[];
  skills?: { name: string; state: string; path: string }[];
  limitations?: string[];
  semanticReview?: string;
  reportPath?: string;
  exitCode?: number;
};
function print<T extends Printable>(data: T, json: boolean) {
  if (json) {
    console.log(JSON.stringify(data, null, 2));
    return;
  }
  if (data.detail) console.log(data.status + "  " + data.detail);
  else console.log([data.command ?? "governance", data.action, data.status].filter(Boolean).join("  "));
  for (const skill of data.skills ?? []) console.log("  " + skill.state + "  " + skill.path);
  if (data.yaml) process.stdout.write(data.yaml);
  if (data.facts)
    for (const [key, v] of Object.entries(data.facts))
      console.log(`  ${key}  ${v.status}  ${v.values.join(", ")}  ${v.evidence.join(", ")}`);
  if (data.results)
    for (const r of data.results) {
      console.log(`  ${r.status}  ${r.id}${r.detail ? "  " + r.detail : ""}`);
      if (r.command)
        console.log("    " + r.cwd + "  " + JSON.stringify(r.command) + "  exit=" + (r.exit ?? "—"));
      if (r.output && r.status !== "PASS") console.log(r.output);
      for (const f of r.findings ?? []) console.log("    " + f.rule + "  " + f.file + "  " + f.message);
      if (r.accepted?.length) console.log("    Baseline entries: " + r.accepted.length);
      for (const limitation of r.limitations ?? []) console.log("    " + limitation);
    }
  for (const field of ["changed", "consumers", "entries", "limitations"] as const)
    if (data[field])
      console.log(
        field + " (" + data[field].length + ")\n" + data[field].map((s: string) => "  " + s).join("\n"),
      );
  if (data.semanticReview) console.log("Semantic review: " + data.semanticReview);
  if (data.reportPath) console.log("Evidence: " + data.reportPath);
}
async function main() {
  const { values: v, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    strict: true,
    options: {
      root: { type: "string" },
      json: { type: "boolean" },
      format: { type: "string" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
      base: { type: "string" },
      timeout: { type: "string" },
      save: { type: "boolean" },
      fresh: { type: "boolean" },
      write: { type: "boolean" },
      agent: { type: "string" },
      "dry-run": { type: "boolean" },
    },
  });
  if (v.version) {
    console.log(VERSION);
    return;
  }
  if (v.help || !positionals.length) {
    process.stdout.write(help);
    return;
  }
  const [cmd, action] = positionals;
  const specific: Record<string, string[]> = {
    skills: ["write", "agent"],
    detect: [],
    init: ["dry-run", "write"],
    doctor: [],
    check: ["base", "timeout"],
    impact: ["base"],
    verify: ["base", "timeout", "save", "fresh"],
    baseline: [],
  };
  if (!Object.hasOwn(specific, cmd)) throw new Error("Unknown command: " + cmd);
  for (const key of Object.keys(v))
    if (!["root", "json", "format", "help", "version", ...specific[cmd]].includes(key))
      throw new Error("--" + key + " does not apply to " + cmd);
  if (v.agent !== undefined && !["agents", "claude", "all"].includes(v.agent))
    throw new Error("Expected --agent agents, claude or all");
  if (v.format !== undefined && !["json", "text"].includes(v.format))
    throw new Error("Expected --format json or text");
  if (v.format === "text" && v.json) throw new Error("Conflicting output formats");
  if (positionals.length > (cmd === "baseline" ? 2 : 1)) throw new Error("Unexpected command arguments");
  if (v.write && v["dry-run"]) throw new Error("Select --write or --dry-run");
  if (v.fresh && (v.save || v.timeout)) throw new Error("--fresh reads saved evidence");
  if (v.base !== undefined && !v.base.trim()) throw new Error("Expected a Git revision");
  const timeout = Number(v.timeout ?? 300);
  if (!Number.isSafeInteger(timeout) || timeout < 1 || timeout > 86400)
    throw new Error("Expected --timeout in seconds (1–86400)");
  const root = realpathSync(v.root ?? process.cwd());
  let result;
  if (cmd === "skills") {
    result = bundledSkills(root, !!v.write, (v.agent ?? "all") as SkillAgent);
  } else if (cmd === "detect") {
    result = { command: cmd, status: "PASS", exitCode: 0, ...detect(root) };
  } else if (cmd === "init") {
    const profile = detect(root),
      config = suggest(profile),
      yaml = stringify(config);
    parseConfig(yaml, root);
    if (v.write) writeAtomic(root, CONFIG, yaml, true);
    result = {
      command: cmd,
      status: "PASS",
      exitCode: 0,
      written: !!v.write,
      exists: existsSync(inside(root, CONFIG)),
      config,
      yaml,
      ...(existsSync(inside(root, DEPENDENCIES))
        ? {}
        : { dependenciesTemplate: dependenciesTemplate() }),
    };
  } else if (cmd === "verify" && v.fresh) {
    result = freshReport(root, v.base);
  } else {
    const cfg = readConfig(root);
    if (cmd === "doctor") result = doctor(root, cfg);
    else if (cmd === "baseline") {
      if (!["show", "create", "shrink"].includes(action ?? "show"))
        throw new Error("Expected baseline show, create or shrink");
      result = manageBaseline(root, cfg, action ?? "show");
    } else if (cmd === "impact") {
      const changes = changeSet(root, v.base);
      const now = analyzeArchitecture(root, cfg.architecture);
      const old =
        changes.base && changes.changed.length
          ? baseImpact(root, changes.base, changes.changed, cfg.architecture)
          : { consumers: [], limitations: [] };
      const changed = new Set(changes.changed);
      const consumers = [...new Set([...impacted(now.edges, changes.changed), ...old.consumers])]
        .filter((p) => !changed.has(p))
        .sort();
      const limitations = [...now.limitations, ...old.limitations];
      result = {
        command: cmd,
        ...changes,
        consumers,
        limitations,
        status: limitations.length ? "UNVERIFIED" : "PASS",
        exitCode: limitations.length ? 3 : 0,
      };
    } else {
      if (process.env.FULLSTACK_GOVERNANCE_RUNNING === "1")
        throw new Error("Recursive governance check in a configured command");
      const report = await runChecks(root, cfg, cmd as "check" | "verify", timeout, v.base);
      if (v.save) writeAtomic(root, REPORT, JSON.stringify(report, null, 2) + "\n");
      result = { ...report, ...(v.save ? { reportPath: REPORT } : {}) };
    }
  }
  print(result, !!v.json || v.format === "json");
  process.exitCode = result.exitCode;
}
try {
  await main();
} catch (error) {
  print(
    { status: "ERROR", exitCode: 2, detail: error instanceof Error ? error.message : String(error) },
    jsonRequested(),
  );
  process.exitCode = 2;
}
