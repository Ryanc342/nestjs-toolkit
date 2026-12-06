import { createHash } from "node:crypto";
import {
  closeSync,
  lstatSync,
  openSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  readSync,
} from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import ts from "typescript";
import { BASELINE, CONFIG, inside, parseBaseline, parseConfig } from "./policy.js";
import type { Config, Finding } from "./types.js";

function git(root: string, ...args: string[]) {
  return spawnSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}
function gitText(root: string, ...args: string[]): string {
  const res = git(root, ...args);
  if (res.error || res.status !== 0)
    throw new Error("Git " + args[0] + ": " + (res.error?.message || res.stderr.trim()));
  return res.stdout;
}
function paths(raw: string) {
  return raw.split("\0").filter(Boolean);
}
function reportPath(p: string) {
  return p.startsWith(".governance/reports/");
}
function versioned(root: string) {
  return git(root, "rev-parse", "--is-inside-work-tree").stdout?.trim() === "true";
}
function observedFiles(root: string, initial: string[]): string[] {
  const skip = new Set([".git", "node_modules", "dist", "build", "coverage", ".next", ".turbo"]);
  const todo = [...new Set(initial)];
  const result: string[] = [];
  const visited = new Set<string>();
  while (todo.length) {
    const dir = todo.pop()!;
    if (visited.has(dir)) continue;
    visited.add(dir);
    const entry = lstatSync(path.join(root, dir), { throwIfNoEntry: false });
    if (!entry?.isDirectory()) {
      if (dir) result.push(dir);
      continue;
    }
    for (const f of readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = dir ? dir + "/" + f.name : f.name;
      if (
        skip.has(f.name) ||
        reportPath(rel + "/") ||
        f.name === "next-env.d.ts" ||
        f.name.endsWith(".tsbuildinfo")
      )
        continue;
      if (f.isDirectory()) todo.push(rel);
      else if (f.isFile() || f.isSymbolicLink()) result.push(rel);
    }
  }
  return result;
}
export function fingerprint(
  root: string,
  config: Config,
): { digest: string; head: string | null; files: number; mode: string } {
  const repo = versioned(root);
  const all = repo
    ? paths(gitText(root, "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "."))
    : observedFiles(root, [""]);
  const declared = [
    CONFIG,
    BASELINE,
    ...config.architecture.roots,
    ...config.architecture.boundaries.map((b) => b.from),
    ...config.checks.map((c) => path.posix.join(c.cwd, "package.json")),
    ...(config.contracts?.generatedFiles ?? []),
    ...(config.contracts?.generator?.inputs ?? []),
    ...[config.contracts?.schema, config.contracts?.baseSchema].filter((s): s is string => !!s),
  ];
  const configured = observedFiles(
    root,
    declared.map((p) => path.relative(root, inside(root, p)).split(path.sep).join("/")),
  );
  const names = [...new Set([...all, ...configured].filter((p) => !reportPath(p)))].sort();
  const hash = createHash("sha256");
  if (repo) {
    const index = paths(gitText(root, "ls-files", "--stage", "-z", "--", ".")).filter(
      (record) => !reportPath(record.slice(record.indexOf("\t") + 1)),
    );
    for (const entry of index) hash.update(JSON.stringify(entry) + "\n");
  }
  const buffer = Buffer.allocUnsafe(128 * 1024);
  for (const rel of names) {
    const absolute = path.join(root, rel);
    const st = lstatSync(absolute, { throwIfNoEntry: false });
    const entry = createHash("sha256");
    let kind = "missing";
    if (st?.isSymbolicLink()) {
      kind = "link";
      entry.update(readlinkSync(absolute));
    } else if (st?.isFile()) {
      kind = st.mode & 0o111 ? "executable" : "file";
      const fd = openSync(absolute, "r");
      try {
        let n: number;
        while ((n = readSync(fd, buffer, 0, buffer.length, null)) > 0)
          entry.update(buffer.subarray(0, n));
      } finally {
        closeSync(fd);
      }
    } else if (st?.isDirectory()) {
      // A tracked directory is generally a submodule. Include its own checkout state.
      if (repo && git(absolute, "rev-parse", "--show-prefix").stdout?.trim() === "") {
        const state = gitText(absolute, "status", "--porcelain=v1", "-z", "--untracked-files=all");
        if (state) throw new Error("Cannot fingerprint a dirty submodule: " + rel);
        kind = "submodule";
        entry.update(gitText(absolute, "rev-parse", "HEAD").trim());
      } else kind = "directory";
    }
    hash.update(JSON.stringify([rel, kind, entry.digest("hex")]) + "\n");
  }
  const head = repo ? git(root, "rev-parse", "--verify", "HEAD").stdout?.trim() || null : null;
  hash.update(JSON.stringify(head));
  return {
    digest: hash.digest("hex"),
    head,
    files: names.length,
    mode: repo ? "git-worktree" : "filesystem",
  };
}

export function changeSet(root: string, ref?: string): { base: string | null; changed: string[] } {
  if (!versioned(root)) throw new Error("Git working tree required for change analysis");
  const head = git(root, "rev-parse", "--verify", "HEAD");
  let base: string | null = head.status === 0 ? head.stdout.trim() : null;
  if (ref) {
    const commit = gitText(root, "rev-parse", "--verify", "--end-of-options", ref + "^{commit}").trim();
    base = gitText(root, "merge-base", "HEAD", commit).trim();
  }
  const diff = base
    ? paths(gitText(root, "diff", "--relative", "--no-renames", "--name-only", "-z", base, "--", "."))
    : paths(gitText(root, "ls-files", "--cached", "-z", "--", "."));
  const staged = paths(
    gitText(root, "diff", "--cached", "--relative", "--no-renames", "--name-only", "-z", "--", "."),
  );
  const untracked = paths(gitText(root, "ls-files", "--others", "--exclude-standard", "-z", "--", "."));
  return {
    base,
    changed: [...new Set([...diff, ...staged, ...untracked].filter((p) => !reportPath(p)))].sort(),
  };
}
function priorContents(root: string, base: string, file: string): string | undefined {
  const prefix = gitText(root, "rev-parse", "--show-prefix").trimEnd();
  const key = prefix + file;
  if (!gitText(root, "ls-tree", "-z", base, "--", ":(literal)" + file).length) return;
  const value = git(root, "show", base + ":" + key);
  if (value.status !== 0) {
    if (/does not exist|exists on disk, but not in/.test(value.stderr)) return;
    throw new Error(value.stderr.trim() || "Could not read base file " + key);
  }
  return value.stdout;
}

/** Changes to previously reviewed governance controls require review before trusting a PR run. */
export function policyChanges(
  root: string,
  base: string,
  config: Config,
  baseline: string[],
  changed: string[],
): Finding[] {
  const found: Finding[] = [];
  const report = (file: string, subject: string, message: string) =>
    found.push({ rule: "POLICY-REVIEW", file, subject, message });
  const historical = priorContents(root, base, BASELINE);
  const oldEntries = new Set(historical === undefined ? [] : parseBaseline(historical));
  for (const key of baseline)
    if (!oldEntries.has(key))
      report(BASELINE, key, "Historical exception added relative to trusted base");
  const previous = priorContents(root, base, CONFIG);
  if (previous !== undefined) {
    const old = parseConfig(previous, root);
    for (const c of old.checks) {
      const now = config.checks.find((current) => current.id === c.id);
      if (
        !now ||
        c.cwd !== now.cwd ||
        JSON.stringify(c.command) !== JSON.stringify(now.command) ||
        (c.phase === "quick" && now.phase === "full")
      )
        report(CONFIG, c.id, "Required command removed, replaced or moved out of quick checks");
    }
    for (const check of old.checks) {
      const [bin, verb, script] = check.command;
      if (!["npm", "pnpm", "yarn", "bun"].includes(path.basename(bin)) || verb !== "run" || !script)
        continue;
      const file = path.posix.join(check.cwd, "package.json");
      const prev = priorContents(root, base, file);
      if (!prev) continue;
      const oldScripts = JSON.parse(prev).scripts ?? {};
      const ref = path.join(root, file);
      const currentScripts = lstatSync(ref, { throwIfNoEntry: false })
        ? (JSON.parse(readFileSync(ref, "utf8")).scripts ?? {})
        : {};
      for (const key of [script, "pre" + script, "post" + script])
        if (oldScripts[key] !== currentScripts[key])
          report(file, key, "Implementation of a required package script changed; review the command.");
    }
    for (const dir of old.architecture.roots)
      if (!config.architecture.roots.includes(dir)) report(CONFIG, dir, "Architecture root removed");
    for (const b of old.architecture.boundaries)
      if (!config.architecture.boundaries.some((n) => n.from === b.from && n.forbid === b.forbid))
        report(CONFIG, JSON.stringify(b), "Dependency boundary removed");
    if (old.architecture.cycles && !config.architecture.cycles)
      report(CONFIG, "cycles", "Cycle check disabled");
    if (old.contracts && JSON.stringify(old.contracts) !== JSON.stringify(config.contracts))
      report(
        CONFIG,
        "contracts",
        "Previously reviewed contract comparison or generator configuration changed",
      );
    if (old.contracts?.baseSchema) {
      const oldSchema = priorContents(root, base, old.contracts.baseSchema);
      if (
        oldSchema !== undefined &&
        oldSchema !== readFileSync(path.join(root, old.contracts.baseSchema), "utf8")
      )
        report(
          old.contracts.baseSchema,
          "contract-base",
          "Reference contract changed relative to trusted base",
        );
    }
  }
  for (const file of changed) {
    if (
      !/\.[cm]?[jt]sx?$/.test(file) ||
      ![...config.architecture.roots, ...config.architecture.boundaries.map((b) => b.from)].some(
        (r) => r === "." || file === r || file.startsWith(r + "/"),
      )
    )
      continue;
    const full = inside(root, file);
    if (!lstatSync(full, { throwIfNoEntry: false })?.isFile()) continue;
    const oldCounts = suppressions(priorContents(root, base, file) ?? "");
    const counts = suppressions(readFileSync(full, "utf8"));
    for (const [kind, count] of counts)
      if (count > (oldCounts.get(kind) ?? 0)) report(file, kind, "New broad check suppression: " + kind);
  }
  return found;
}

function suppressions(source: string): Map<string, number> {
  const counts = new Map<string, number>();
  // Use compiler comment ranges to avoid treating directive examples in string literals as flags.
  const file = ts.createSourceFile(
    "source.tsx",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const seen = new Set<number>();
  function inspect(pos: number) {
    for (const c of [
      ...(ts.getLeadingCommentRanges(source, pos) ?? []),
      ...(ts.getTrailingCommentRanges(source, pos) ?? []),
    ]) {
      if (seen.has(c.pos)) continue;
      seen.add(c.pos);
      const text = source
        .slice(c.pos + 2, c.kind === ts.SyntaxKind.MultiLineCommentTrivia ? c.end - 2 : c.end)
        .trim();
      const kind = /^@ts-nocheck\b/.test(text)
        ? "@ts-nocheck"
        : /^eslint-disable(?:\s*|\s+--.*)$/.test(text)
          ? "eslint-disable"
          : undefined;
      if (kind) counts.set(kind, (counts.get(kind) ?? 0) + 1);
    }
  }
  function visit(n: ts.Node) {
    inspect(n.pos);
    inspect(n.end);
    ts.forEachChild(n, visit);
  }
  visit(file);
  return counts;
}
