import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ts from "typescript";
import { analyzeArchitecture, impacted, workspaceMatch, workspacePatterns } from "./architecture.js";
import { CONFIG, parseConfig } from "./policy.js";
import type { Architecture } from "./types.js";

type Impact = { consumers: string[]; limitations: string[] };
type Entry = { oid: string; size: number; regular: boolean };
const source = /\.[cm]?[jt]sx?$/i;
const excluded = new Set([
  ".git",
  ".governance",
  ".next",
  ".turbo",
  "node_modules",
  "dist",
  "build",
  "coverage",
  "out",
]);
const maxFile = 2 * 1024 * 1024;
const maxContent = 32 * 1024 * 1024;
const maxFiles = 4096;

function safe(p: string): boolean {
  return (
    typeof p === "string" &&
    p.length > 0 &&
    !/[\\\u0000-\u001f]/.test(p) &&
    !path.win32.isAbsolute(p) &&
    !/^[a-z]:/i.test(p) &&
    !p.split("/").includes("..") &&
    !p.split("/").some((part) => excluded.has(part.toLowerCase()))
  );
}

function git(root: string, args: string[], maxBuffer: number, input?: string): Buffer {
  const result = spawnSync("git", ["--no-replace-objects", "-C", root, ...args], {
    input,
    maxBuffer,
    env: { ...process.env, GIT_NO_LAZY_FETCH: "1", GIT_TERMINAL_PROMPT: "0" },
  });
  if (result.error || result.status !== 0)
    throw new Error(
      "Base impact: unable to read the requested Git revision or its objects within the size limit.",
    );
  return result.stdout;
}

function tree(root: string, revision: string): Map<string, Entry> {
  const commit = git(root, ["rev-parse", "--verify", "--end-of-options", revision + "^{commit}"], 1024)
    .toString()
    .trim();
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit)) throw new Error("Base impact: invalid commit.");
  // Git makes these names relative to -C, including when the project is nested in a repository.
  const raw = git(root, ["ls-tree", "-rlz", commit, "--", "."], 16 * 1024 * 1024).toString("utf8");
  const entries = new Map<string, Entry>();
  for (const line of raw.split("\0")) {
    if (!line) continue;
    const tab = line.indexOf("\t");
    const name = line.slice(tab + 1);
    if (!safe(name) || name.includes("\uFFFD") || name.endsWith(".map")) continue;
    const [mode, type, oid, bytes] = line.slice(0, tab).trim().split(/\s+/);
    entries.set(name, {
      oid,
      size: Number(bytes),
      regular: type === "blob" && /^100(644|755)$/.test(mode),
    });
  }
  return entries;
}

function priorGraph(
  root: string,
  dir: string,
  entries: Map<string, Entry>,
  changed: string[],
  current: Architecture,
): Impact {
  const limitations = new Set<string>();
  const written = new Set<string>();
  const contents = new Map<string, string>();
  const directories = new Set(["."]);
  for (const file of entries.keys()) {
    for (
      let parent = path.posix.dirname(file);
      !directories.has(parent);
      parent = path.posix.dirname(parent)
    )
      directories.add(parent);
  }
  let bytes = 0;
  function write(name: string, data: string) {
    if (written.has(name)) return;
    if (!safe(name) || !entries.has(name)) throw new Error("Base impact: invalid snapshot path.");
    if (written.size >= maxFiles)
      throw new Error("Base impact: exceeded the 4,096-file snapshot limit.");
    const dest = path.join(dir, name);
    mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
    writeFileSync(dest, data, { flag: "wx", mode: 0o600 });
    written.add(name);
  }
  // Batch regular blobs by object ID. Git filters, checkout hooks, and package scripts never run.
  function load(names: string[]) {
    const pending: [string, Entry][] = [];
    for (const name of names) {
      const e = entries.get(name);
      if (contents.has(name) || !e) continue;
      if (!e.regular || e.size > maxFile) {
        limitations.add(`Base ${name}: skipped a symlink, submodule, or blob larger than 2 MiB.`);
        continue;
      }
      bytes += e.size;
      if (bytes > maxContent || written.size + pending.length >= maxFiles)
        throw new Error("Base impact: exceeded the 32 MiB or 4,096-file snapshot limit.");
      pending.push([name, e]);
    }
    if (!pending.length) return;
    const input = pending.map(([, e]) => e.oid + "\n").join("");
    const result = git(root, ["cat-file", "--batch"], maxContent + 1024 * 1024, input);
    let offset = 0;
    for (const [name, e] of pending) {
      const headerEnd = result.indexOf(10, offset);
      if (headerEnd < 0 || result.toString("ascii", offset, headerEnd) !== `${e.oid} blob ${e.size}`)
        throw new Error("Base impact: incomplete Git blob response.");
      const end = headerEnd + 1 + e.size;
      if (result[end] !== 10) throw new Error("Base impact: incomplete Git blob contents.");
      const data = result.toString("utf8", headerEnd + 1, end);
      contents.set(name, data);
      offset = end + 1;
    }
  }
  // The sparse graph must still know which unresolved bare imports refer to local workspaces.
  const descriptors = ["package.json", "pnpm-workspace.yaml"].filter((name) => entries.has(name));
  load(descriptors);
  try {
    const patterns = workspacePatterns(
      contents.get("package.json"),
      contents.get("pnpm-workspace.yaml"),
    );
    const members = patterns.length
      ? [...entries.keys()].filter(
          (name) => name.endsWith("/package.json") && workspaceMatch(path.posix.dirname(name), patterns),
        )
      : [];
    load(members);
    for (const name of [...descriptors, ...members]) {
      const text = contents.get(name);
      if (text !== undefined) write(name, text);
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Base impact:")) throw error;
    limitations.add("Base workspace declarations could not be fully parsed.");
  }
  let config = current;
  if (entries.has(CONFIG)) {
    load([CONFIG]);
    try {
      config = parseConfig(contents.get(CONFIG) ?? "", dir).architecture;
    } catch {
      limitations.add("Base governance config could not be read. Using current architecture roots.");
    }
  }
  const roots = [...new Set([...config.roots, ...config.boundaries.map((b) => b.from)])]
    .filter((p) => {
      if (safe(p)) return true;
      limitations.add("Base impact: excluded an unsafe or ignored source root.");
      return false;
    })
    .map((p) => path.posix.normalize(p).replace(/\/$/, "") || ".");
  const scoped = [...entries.keys()].filter(
    (name) =>
      roots.some((r) => r === "." || name === r || name.startsWith(r + "/")) && source.test(name),
  );
  load(scoped);

  // Consult the tree as metadata. Materialize just the support files and imported sources
  // requested by the compiler, including aliases reaching outside the configured source roots.
  const rel = (p: string) => path.relative(dir, p).split(path.sep).join("/") || ".";
  function configContent(p: string): string | undefined {
    const name = rel(p);
    if (!safe(name) || !name.toLowerCase().endsWith(".json")) return;
    load([name]);
    const text = contents.get(name);
    if (text !== undefined) write(name, text);
    return text;
  }
  const host: ts.ParseConfigHost & ts.ModuleResolutionHost = {
    useCaseSensitiveFileNames: true,
    readFile: configContent,
    fileExists: (p) => !!entries.get(rel(p))?.regular,
    directoryExists: (p) => directories.has(rel(p)),
    readDirectory: () => [],
    realpath: (p) => p,
    getCurrentDirectory: () => dir,
  };
  const fallback: ts.CompilerOptions = {
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowJs: true,
  };
  const configs = new Map<string, ts.CompilerOptions>();
  function options(at: string): ts.CompilerOptions {
    const cached = configs.get(at);
    if (cached) return cached;
    let opts = fallback;
    const nearest = ["tsconfig.json", "jsconfig.json"]
      .map((n) => path.join(at, n))
      .find((p) => entries.has(rel(p)));
    if (nearest) {
      const input = ts.readConfigFile(nearest, configContent);
      opts = ts.parseJsonConfigFileContent(input.config ?? {}, host, at, {}, nearest).options;
    } else if (at !== dir) opts = options(path.dirname(at));
    configs.set(at, opts);
    return opts;
  }
  const queue = new Set(scoped);
  for (const name of queue) {
    load([name]);
    const data = contents.get(name);
    if (data === undefined) continue;
    write(name, data);
    const file = path.join(dir, name);
    const opts = options(path.dirname(file));
    // Implied format depends on ancestor package.json. Read it through the confined host.
    ts.getImpliedNodeFormatForFile(file, undefined, host, opts);
    const imports = ts.preProcessFile(data, true, true).importedFiles;
    for (const { fileName: specifier } of imports) {
      // Make candidate targets available for the exact per-usage mode in analyzeArchitecture.
      // The final graph decides which conditional branch each actual import references.
      const modes: ts.ResolutionMode[] = [undefined, ts.ModuleKind.ESNext, ts.ModuleKind.CommonJS];
      for (const mode of modes) {
        const module = ts.resolveModuleName(
          specifier,
          file,
          opts,
          host,
          undefined,
          undefined,
          mode,
        ).resolvedModule;
        const resolved =
          module?.resolvedFileName ??
          (specifier.startsWith(".") ? path.resolve(path.dirname(file), specifier) : undefined);
        if (!resolved) continue;
        const target = rel(resolved);
        const entry = entries.get(target);
        if (!entry?.regular) continue;
        if (source.test(target)) queue.add(target);
        else write(target, ""); // Local assets need a path for impact, never their bytes.
      }
    }
  }
  const graph = analyzeArchitecture(dir, { roots, boundaries: [], cycles: false });
  // A malformed config diagnostic may contain text or absolute paths. Retain its location only.
  for (const message of graph.limitations) {
    const file = message.split(":")[0];
    if (file.endsWith(".json") || message.includes("Syntax error:"))
      limitations.add(`Base ${file}: source or compiler configuration could not be fully parsed.`);
    else limitations.add("Base " + message);
  }
  return { consumers: impacted(graph.edges, changed), limitations: [...limitations].sort() };
}

export function baseImpact(root: string, base: string, changed: string[], config: Architecture): Impact {
  const empty: Impact = { consumers: [], limitations: [] };
  if (!changed.length) return empty;
  if (changed.some((p) => !safe(p) && (path.win32.isAbsolute(p) || p.split(/[\\/]/).includes(".."))))
    return {
      consumers: [],
      limitations: ["Base impact: changed paths must be confined to the project."],
    };
  let dir: string | undefined;
  try {
    const entries = tree(root, base);
    if (!changed.some((p) => entries.has(p))) return empty;
    dir = realpathSync(mkdtempSync(path.join(tmpdir(), "governance-base-impact-")));
    return priorGraph(root, dir, entries, changed, config);
  } catch (e) {
    const message =
      e instanceof Error && e.message.startsWith("Base impact:")
        ? e.message
        : "Base impact: unable to build the confined snapshot.";
    return { consumers: [], limitations: [message] };
  } finally {
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
}
