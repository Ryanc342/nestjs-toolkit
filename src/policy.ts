import {
  accessSync,
  closeSync,
  constants,
  existsSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { parseDocument } from "yaml";
import type { Architecture, Check, Config, Contracts, Finding } from "./types.js";

export const CONFIG = "governance.config.yaml";
export const BASELINE = ".governance/baseline.json";
export const REPORT = ".governance/reports/last.json";

export function inside(root: string, relative: string): string {
  if (
    !relative ||
    path.isAbsolute(relative) ||
    relative.includes("\0") ||
    relative.split(/[\\/]/).includes("..")
  )
    throw new Error("Expected a project-relative path: " + relative);
  const target = path.resolve(root, relative);
  // Verify existing ancestors too, including dangling links, before writing a new file.
  let current = root;
  for (const part of path.relative(root, target).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    if (!existsSync(current) && !lstatSync(current, { throwIfNoEntry: false })) break;
    const rel = path.relative(root, realpathSync(current));
    if (rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel))
      throw new Error("Path resolves outside project: " + relative);
  }
  return target;
}

export function writeAtomic(root: string, name: string, content: string, exclusive = false): void {
  const target = inside(root, name);
  mkdirSync(path.dirname(target), { recursive: true });
  const tmp = path.join(path.dirname(target), ".governance-tmp-" + randomUUID());
  const fd = openSync(tmp, "wx", 0o600);
  try {
    try {
      writeFileSync(fd, content);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    if (exclusive) linkSync(tmp, target);
    else renameSync(tmp, target);
  } finally {
    rmSync(tmp, { force: true });
  }
}

function object(value: unknown, label: string, allowed: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(label + " must be an object");
  for (const key of Object.keys(value))
    if (!allowed.includes(key)) throw new Error("Unknown " + label + " field: " + key);
  return value as Record<string, unknown>;
}
function list(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(label + " must be an array");
  return value;
}
function string(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim() || value.includes("\0"))
    throw new Error("Invalid " + label);
  return value;
}
function strings(value: unknown, label: string): string[] {
  return list(value, label).map((v) => string(v, label));
}

export function parseConfig(text: string, root: string): Config {
  const doc = parseDocument(text);
  if (doc.errors.length) throw new Error(doc.errors[0].message);
  const raw = object(doc.toJS({ maxAliasCount: 50 }), "config", [
    "version",
    "architecture",
    "contracts",
    "checks",
  ]);
  if (raw.version !== 1) throw new Error("Unsupported configuration version");
  const local = (v: unknown) => {
    const s = string(v, "path");
    inside(root, s);
    return s;
  };
  const command = (v: unknown) => {
    const argv = strings(v, "command");
    if (!argv.length) throw new Error("Empty command");
    return argv;
  };
  const ids = new Set<string>();
  const checks: Check[] = list(raw.checks, "checks").map((v) => {
    const c = object(v, "check", ["id", "cwd", "phase", "command"]);
    const id = string(c.id, "check id");
    if (ids.has(id) || !/^[\w.:-]+$/.test(id)) throw new Error("Invalid or duplicate check id: " + id);
    ids.add(id);
    if (c.phase !== "quick" && c.phase !== "full")
      throw new Error("Expected quick or full phase: " + id);
    return { id, cwd: local(c.cwd), phase: c.phase, command: command(c.command) };
  });
  const a = object(raw.architecture, "architecture", ["roots", "boundaries", "cycles"]);
  if (typeof a.cycles !== "boolean") throw new Error("cycles must be boolean");
  const architecture: Architecture = {
    roots: list(a.roots, "roots").map(local),
    cycles: a.cycles,
    boundaries: list(a.boundaries, "boundaries").map((v) => {
      const b = object(v, "boundary", ["from", "forbid"]);
      return { from: local(b.from), forbid: local(b.forbid) };
    }),
  };
  if (!architecture.roots.length && (architecture.boundaries.length || architecture.cycles))
    throw new Error("Architecture rules require source roots");
  let contracts: Contracts | undefined;
  if (raw.contracts !== undefined) {
    const c = object(raw.contracts, "contracts", [
      "schema",
      "baseSchema",
      "generatedFiles",
      "generator",
    ]);
    contracts = {};
    if (c.schema !== undefined) contracts.schema = local(c.schema);
    if (c.baseSchema !== undefined) contracts.baseSchema = local(c.baseSchema);
    if (!!contracts.schema !== !!contracts.baseSchema) throw new Error("Set both schema and baseSchema");
    if (c.generatedFiles !== undefined)
      contracts.generatedFiles = list(c.generatedFiles, "generatedFiles").map(local);
    if (c.generator !== undefined) {
      const g = object(c.generator, "generator", ["command", "inputs", "cwd"]);
      contracts.generator = {
        command: command(g.command),
        inputs: list(g.inputs, "inputs").map(local),
        cwd: local(g.cwd ?? "."),
      };
    }
    if (
      !!contracts.generator !== !!contracts.generatedFiles?.length ||
      (!contracts.schema && !contracts.generator)
    )
      throw new Error("Configure a schema pair or a generator with generatedFiles");
  }
  return { version: 1, checks, architecture, ...(contracts ? { contracts } : {}) };
}

export function readConfig(root: string): Config {
  return parseConfig(readFileSync(inside(root, CONFIG), "utf8"), root);
}

export function missingTool(root: string, check: Check): string | undefined {
  const cwd = inside(root, check.cwd);
  if (!existsSync(cwd) || !statSync(cwd).isDirectory()) return "Missing command directory: " + check.cwd;
  const tool = check.command[0];
  const dirs =
    tool.includes("/") || tool.includes("\\") ? [""] : (process.env.PATH ?? "").split(path.delimiter);
  const extensions =
    process.platform === "win32" ? ["", ...(process.env.PATHEXT ?? ".EXE;.CMD").split(";")] : [""];
  for (const dir of dirs)
    for (const ext of extensions) {
      const file = path.resolve(cwd, dir, tool + ext);
      try {
        accessSync(file, constants.X_OK);
        if (statSync(file).isFile()) return;
      } catch {
        /* try next PATH entry */
      }
    }
  return "Executable not found: " + tool;
}

export function findingKey(f: Finding): string {
  return JSON.stringify([f.rule, f.file, f.subject]);
}
export function baselineEligible(f: Finding): boolean {
  return f.rule === "ARC-03" || f.rule === "ARC-04";
}
export function parseBaseline(text: string): string[] {
  const data = object(JSON.parse(text), "baseline", ["version", "entries"]);
  if (data.version !== 1) throw new Error("Unsupported baseline version");
  const entries = strings(data.entries, "entries");
  for (const entry of entries) {
    const key = JSON.parse(entry);
    if (
      !Array.isArray(key) ||
      key.length !== 3 ||
      !key.every((v) => typeof v === "string" && v.length) ||
      !["ARC-03", "ARC-04"].includes(key[0]) ||
      JSON.stringify(key) !== entry
    )
      throw new Error("Invalid baseline identity");
  }
  if (new Set(entries).size !== entries.length) throw new Error("Duplicate baseline identity");
  return entries.sort();
}
export function readBaseline(root: string): string[] {
  const file = inside(root, BASELINE);
  return existsSync(file) ? parseBaseline(readFileSync(file, "utf8")) : [];
}
