import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { parse as parseYaml } from "yaml";
import type { Analysis, Architecture, Boundary, Finding } from "./types.js";

type Edge = { from: string; to: string };
type Graph = Map<string, string[]>;
type ImportRef = { node: ts.StringLiteralLike; typeOnly: boolean };
const sourceExtension = /\.[cm]?[jt]sx?$/i;
const excluded = new Set([
  ".git",
  "node_modules",
  ".next",
  ".turbo",
  ".governance",
  "coverage",
  "dist",
  "build",
  "out",
]);
const posix = (p: string) => p.split(path.sep).join("/");
const within = (file: string, prefix: string) =>
  prefix === "." || file === prefix || file.startsWith(prefix + "/");
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function references(
  file: ts.SourceFile,
  verbatim: boolean,
  warn: (message: string) => void,
): ImportRef[] {
  const refs: ImportRef[] = [];
  function add(node: ts.Node | undefined, typeOnly = false) {
    if (node && ts.isStringLiteralLike(node)) {
      refs.push({ node, typeOnly: typeOnly || file.isDeclarationFile });
    } else {
      const line = node ? file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1 : 1;
      warn(`Line ${line}: non-literal module reference cannot be resolved statically.`);
    }
  }
  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      const names = clause?.namedBindings;
      const allTypes =
        !clause?.name &&
        names &&
        ts.isNamedImports(names) &&
        names.elements.length > 0 &&
        names.elements.every((item) => item.isTypeOnly);
      add(node.moduleSpecifier, clause?.isTypeOnly || (!!allTypes && !verbatim));
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      const names = node.exportClause;
      const allTypes =
        names &&
        ts.isNamedExports(names) &&
        names.elements.length > 0 &&
        names.elements.every((item) => item.isTypeOnly);
      add(node.moduleSpecifier, node.isTypeOnly || (!!allTypes && !verbatim));
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference)
    ) {
      add(node.moduleReference.expression, node.isTypeOnly);
    } else if (ts.isImportTypeNode(node)) {
      add(ts.isLiteralTypeNode(node.argument) ? node.argument.literal : node.argument, true);
    } else if (ts.isCallExpression(node)) {
      if (
        node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === "require")
      ) {
        add(node.arguments[0]);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return refs;
}

function indexGraph(edges: Edge[], reverse: boolean): Graph {
  const graph: Graph = new Map();
  for (const edge of edges) {
    const from = reverse ? edge.to : edge.from;
    const to = reverse ? edge.from : edge.to;
    if (!graph.has(from)) graph.set(from, []);
    graph.get(from)!.push(to);
  }
  return graph;
}

export function impacted(edges: Edge[], changed: string[]): string[] {
  const consumers = indexGraph(edges, true);
  const seeds = new Set(changed.map((p) => path.posix.normalize(p)));
  const seen = new Set(seeds);
  for (const file of seen) {
    for (const consumer of consumers.get(file) ?? []) seen.add(consumer);
  }
  return [...seen].filter((file) => !seeds.has(file)).sort();
}

// Kosaraju's algorithm isolates cyclic components before we look for evidence paths.
// Both traversals use explicit stacks so deep import chains need no extra call stack.
function components(graph: Graph, reverse: Graph): Map<string, number> {
  const seen = new Set<string>();
  const finished: string[] = [];
  for (const start of graph.keys()) {
    if (seen.has(start)) continue;
    seen.add(start);
    const stack = [{ file: start, index: 0 }];
    while (stack.length) {
      const top = stack[stack.length - 1];
      const next = graph.get(top.file)?.[top.index++];
      if (next === undefined) {
        finished.push(top.file);
        stack.pop();
      } else if (!seen.has(next)) {
        seen.add(next);
        stack.push({ file: next, index: 0 });
      }
    }
  }
  const groups = new Map<string, number>();
  for (const start of finished.reverse()) {
    if (groups.has(start)) continue;
    const id = groups.size;
    const stack = [start];
    groups.set(start, id);
    while (stack.length) {
      for (const next of reverse.get(stack.pop()!) ?? []) {
        if (groups.has(next)) continue;
        groups.set(next, id);
        stack.push(next);
      }
    }
  }
  return groups;
}

function cycleFindings(edges: Edge[]): Finding[] {
  const graph = indexGraph(edges, false);
  const groups = components(graph, indexGraph(edges, true));
  const findings: Finding[] = [];
  for (const { from, to } of edges) {
    if (groups.get(from) !== groups.get(to)) continue;
    const parents = new Map<string, string | undefined>([[to, undefined]]);
    for (const file of parents.keys()) {
      if (parents.has(from)) break;
      for (const next of graph.get(file) ?? []) {
        if (groups.get(next) === groups.get(from) && !parents.has(next)) parents.set(next, file);
      }
    }
    const back: string[] = [];
    for (let p: string | undefined = from; p !== undefined; p = parents.get(p)) back.push(p);
    findings.push({
      rule: "ARC-04",
      file: from,
      subject: to,
      message: `Import cycle: ${[from, ...back.reverse()].join(" -> ")}`,
    });
  }
  return findings;
}

function aliasMatches(specifier: string, options: ts.CompilerOptions): boolean {
  return Object.keys(options.paths ?? {}).some((pattern) => {
    const star = pattern.indexOf("*");
    return star < 0
      ? specifier === pattern
      : specifier.startsWith(pattern.slice(0, star)) && specifier.endsWith(pattern.slice(star + 1));
  });
}

// The same selector is used against the working tree and the bounded Git snapshot.
export function workspacePatterns(json?: string, yaml?: string): string[] {
  const npm = json === undefined ? undefined : JSON.parse(json)?.workspaces;
  const pnpm = yaml === undefined ? undefined : parseYaml(yaml)?.packages;
  const patterns = [];
  for (const values of [Array.isArray(npm) ? npm : npm?.packages, pnpm]) {
    if (values === undefined) continue;
    if (!Array.isArray(values) || values.some((value) => typeof value !== "string"))
      throw new Error("Invalid workspace patterns");
    for (const value of values as string[])
      patterns.push(value.replace(/^(!?)\.\//, "$1").replace(/\/$/, ""));
  }
  return patterns;
}

export function workspaceMatch(dir: string, patterns: string[]): boolean {
  const matches = (pattern: string) => path.posix.matchesGlob(dir, pattern);
  return (
    patterns.some((p) => !p.startsWith("!") && matches(p)) &&
    !patterns.some((p) => p.startsWith("!") && matches(p.slice(1)))
  );
}

function workspaceNames(
  base: string,
  read: (file: string) => string | undefined,
  warn: (msg: string) => void,
): Set<string> {
  const names = new Set<string>();
  try {
    const patterns = workspacePatterns(read("package.json"), read("pnpm-workspace.yaml"));
    const ranges = patterns
      .filter((p) => !p.startsWith("!"))
      .map((pattern) => {
        const parts = pattern.split("/");
        const firstGlob = parts.findIndex((part) => /[*?{}()[\]!+@]/.test(part));
        const prefix = parts.slice(0, firstGlob === -1 ? parts.length : firstGlob).join("/");
        return { prefix, depth: pattern.includes("**") ? Infinity : parts.length };
      });
    if (!ranges.length) return names;
    const pending = [""];
    while (pending.length) {
      const dir = pending.pop()!;
      for (const entry of readdirSync(path.join(base, dir), { withFileTypes: true })) {
        if (!entry.isDirectory() || excluded.has(entry.name)) continue;
        const child = path.posix.join(dir, entry.name);
        if (workspaceMatch(child, patterns)) {
          const manifest = read(child + "/package.json");
          if (manifest !== undefined) {
            try {
              const name = JSON.parse(manifest)?.name;
              if (typeof name === "string") names.add(name);
            } catch {
              warn(child + "/package.json: could not read declared workspace package name.");
            }
          }
        }
        // e.g. packages/* only needs the immediate children of packages.
        if (
          ranges.some(
            ({ prefix, depth }) =>
              child.split("/").length < depth &&
              (!prefix || within(prefix, child) || within(child, prefix)),
          )
        )
          pending.push(child);
      }
    }
  } catch {
    warn("Could not fully read workspace declarations and package identities.");
  }
  return names;
}

export function analyzeArchitecture(root: string, config: Architecture): Analysis & { edges: Edge[] } {
  const limitations = new Set<string>();
  const findings: Finding[] = [];
  const base = realpathSync(root);
  const relative = (p: string) => posix(path.relative(base, p)) || ".";
  const inside = (p: string) => {
    const rel = relative(p);
    return !path.isAbsolute(rel) && rel !== ".." && !rel.startsWith("../");
  };
  const ignored = (p: string) =>
    relative(p)
      .split("/")
      .some((part) => excluded.has(part));

  // TypeScript probes many candidate filenames. Cache only within this invocation.
  const canonicalCache = new Map<string, string | undefined>();
  function canonical(p: string): string | undefined {
    const absolute = path.resolve(p);
    if (!inside(absolute)) return undefined;
    if (!canonicalCache.has(absolute)) {
      try {
        const physical = realpathSync(absolute);
        canonicalCache.set(absolute, inside(physical) ? physical : undefined);
      } catch {
        canonicalCache.set(absolute, undefined);
      }
    }
    return canonicalCache.get(absolute);
  }

  function configured(value: unknown, label: string): string | undefined {
    if (
      typeof value !== "string" ||
      !value.trim() ||
      value.includes("\0") ||
      value.includes("\\") ||
      path.isAbsolute(value) ||
      path.win32.isAbsolute(value) ||
      value.split("/").includes("..")
    ) {
      limitations.add(`${label}: expected a project-relative path, received ${JSON.stringify(value)}.`);
      return;
    }
    const absolute = path.resolve(base, value);
    const physical = canonical(absolute);
    if (!physical || ignored(absolute) || ignored(physical)) {
      limitations.add(`${label}: ${value} is missing, excluded, or outside the project.`);
      return;
    }
    return physical;
  }

  const files = new Set<string>();
  function discover(start: string): number {
    let count = 0;
    const pending = [start];
    while (pending.length) {
      const p = pending.pop()!;
      try {
        if (statSync(p).isFile()) {
          if (sourceExtension.test(p)) {
            files.add(p);
            count++;
          }
          continue;
        }
        for (const child of readdirSync(p, { withFileTypes: true })) {
          if (excluded.has(child.name)) continue;
          const dest = path.join(p, child.name);
          if (child.isDirectory() || (child.isFile() && sourceExtension.test(child.name)))
            pending.push(dest);
          if (child.isSymbolicLink())
            limitations.add(`${relative(dest)}: skipped symlink during source discovery.`);
        }
      } catch {
        limitations.add(`${relative(p)}: source path could not be read.`);
      }
    }
    return count;
  }
  if (!Array.isArray(config?.roots) || !config.roots.length)
    limitations.add("No architecture source roots configured.");
  const scannedRoots: string[] = [];
  function scanScope(target: string, label: string) {
    const prefix = relative(target);
    if (scannedRoots.some((root) => within(prefix, root))) return;
    if (discover(target) === 0)
      limitations.add(label + ": configured root contains no TypeScript or JavaScript sources.");
    scannedRoots.push(prefix);
  }
  for (const value of Array.isArray(config?.roots) ? config.roots : []) {
    const start = configured(value, "architecture.roots");
    if (start) scanScope(start, value);
  }
  const boundaries: Boundary[] = [];
  if (!Array.isArray(config?.boundaries)) limitations.add("architecture.boundaries must be an array.");
  for (const rule of Array.isArray(config?.boundaries) ? config.boundaries : []) {
    const from = configured(rule?.from, "architecture.boundaries.from");
    const forbid = configured(rule?.forbid, "architecture.boundaries.forbid");
    if (from) scanScope(from, rule.from);
    if (from && forbid) boundaries.push({ from: relative(from), forbid: relative(forbid) });
  }
  if (typeof config?.cycles !== "boolean") limitations.add("architecture.cycles must be a boolean.");

  const host: ts.ModuleResolutionHost & ts.ParseConfigHost = {
    useCaseSensitiveFileNames: ts.sys.useCaseSensitiveFileNames,
    fileExists: (p) => !!canonical(p) && ts.sys.fileExists(p),
    directoryExists: (p) => !!canonical(p) && ts.sys.directoryExists(p),
    readFile: (p) => (canonical(p) ? ts.sys.readFile(p) : undefined),
    realpath: (p) => canonical(p) ?? p,
    readDirectory: () => [], // roots are inventoried above; only compiler options are needed
  };
  const fallback: ts.CompilerOptions = {
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowJs: true,
  };
  const settings = new Map<string, ts.CompilerOptions>();
  function optionsFor(directory: string): ts.CompilerOptions {
    const cached = settings.get(directory);
    if (cached) return cached;
    const configFile = ["tsconfig.json", "jsconfig.json"]
      .map((name) => path.join(directory, name))
      .find((p) => existsSync(p));
    let options: ts.CompilerOptions;
    if (configFile) {
      const read = ts.readConfigFile(configFile, host.readFile);
      const parsed = ts.parseJsonConfigFileContent(read.config ?? {}, host, directory, {}, configFile);
      for (const error of [...(read.error ? [read.error] : []), ...parsed.errors]) {
        if (error.code === 18003) continue; // readDirectory intentionally supplies no input filenames
        limitations.add(
          `${relative(configFile)}: ${ts.flattenDiagnosticMessageText(error.messageText, " ")}`,
        );
      }
      options = parsed.options;
    } else {
      options = directory === base ? fallback : optionsFor(path.dirname(directory));
    }
    settings.set(directory, options);
    return options;
  }

  const workspaces = workspaceNames(
    base,
    (name) => {
      const file = canonical(path.join(base, name));
      return file && readFileSync(file, "utf8");
    },
    (message) => limitations.add(message),
  );
  const pairs = new Map<string, Edge & { runtime: boolean }>();
  for (const file of files) {
    const from = relative(file);
    const warn = (message: string) => {
      limitations.add(`${from}: ${message}`);
    };
    let content: string;
    try {
      content = readFileSync(file, "utf8");
    } catch {
      warn("Unable to read source.");
      continue;
    }
    if (
      path.basename(file) === "next-env.d.ts" &&
      /^\/\/\/\s*<reference types=["']next["']/m.test(content) &&
      /\/\/ NOTE: This file should not be edited/.test(content)
    )
      continue;
    const options = optionsFor(path.dirname(file));
    const impliedNodeFormat = ts.getImpliedNodeFormatForFile(file, undefined, host, options);
    const source = ts.createSourceFile(
      file,
      content,
      { languageVersion: ts.ScriptTarget.Latest, impliedNodeFormat },
      true,
    );
    // TS 5.9 records syntax diagnostics on the parsed source, outside the public SourceFile type.
    for (const error of (source as ts.SourceFile & { parseDiagnostics: readonly ts.Diagnostic[] })
      .parseDiagnostics) {
      warn(`Syntax error: ${ts.flattenDiagnosticMessageText(error.messageText, " ")}`);
    }
    for (const { node, typeOnly } of references(source, options.verbatimModuleSyntax === true, warn)) {
      const specifier = node.text;
      const relativeImport = specifier.startsWith(".");
      const mode = ts.getModeForUsageLocation(source, node, options);
      const resolved = ts.resolveModuleName(
        specifier,
        file,
        options,
        host,
        undefined,
        undefined,
        mode,
      ).resolvedModule;
      let target: string | undefined;
      if (resolved) {
        target = canonical(resolved.resolvedFileName);
        if (!relativeImport && target && relative(target).split("/").includes("node_modules")) continue;
      } else if (relativeImport) {
        // Styles, images and other directly imported local assets also have consumers.
        const asset = path.resolve(path.dirname(file), specifier);
        if (host.fileExists(asset)) target = canonical(asset);
      }
      if (!target || ignored(target)) {
        const [first, subpath] = specifier.split("/");
        const baseUrlDirectory =
          options.baseUrl && subpath && canonical(path.resolve(options.baseUrl, first));
        const pkg = first.startsWith("@") ? first + "/" + subpath : first;
        const local =
          workspaces.has(pkg) ||
          relativeImport ||
          specifier.startsWith("/") ||
          specifier.startsWith("#") ||
          aliasMatches(specifier, options) ||
          (baseUrlDirectory && ts.sys.directoryExists(baseUrlDirectory));
        if (local) warn(`Unresolved or excluded local import ${JSON.stringify(specifier)}.`);
        continue;
      }
      const to = relative(target);
      const key = JSON.stringify([from, to]);
      const runtime = !typeOnly && !/\.d\.[cm]?ts$/i.test(target);
      const old = pairs.get(key);
      if (old) old.runtime ||= runtime;
      else pairs.set(key, { from, to, runtime });
      if (sourceExtension.test(target)) files.add(target);
    }
  }
  const ordered = [...pairs.values()].sort((a, b) => compare(a.from, b.from) || compare(a.to, b.to));
  for (const { from, to } of ordered) {
    if (boundaries.some((rule) => within(from, rule.from) && within(to, rule.forbid))) {
      findings.push({
        rule: "ARC-03",
        file: from,
        subject: to,
        message: `Forbidden direct dependency: ${from} -> ${to}`,
      });
    }
  }
  if (config?.cycles === true) findings.push(...cycleFindings(ordered.filter((edge) => edge.runtime)));
  return {
    findings,
    limitations: [...limitations].sort(),
    edges: ordered.map(({ from, to }) => ({ from, to })),
  };
}
