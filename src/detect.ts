import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join, posix } from "node:path";
import ts from "typescript";
import { parse as parseYaml } from "yaml";
import type { Check, Config, Fact, ProjectProfile } from "./types.js";

type RecordValue = Record<string, unknown>;
const record = (value: unknown): RecordValue =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as RecordValue) : {};
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
const unique = (values: string[]) => [...new Set(values)].sort();
const inside = (file: string, dir: string) => dir === "." || file === dir || file.startsWith(dir + "/");
const source = /\.[cm]?[jt]sx?$/i;
const runtimeSource = (file: string) =>
  source.test(file) &&
  !/(?:^|\/)(?:tests?|__tests__|e2e)(?:\/|$)|\.(?:d|spec|test)\.[cm]?[jt]sx?$/.test(file);
const excluded = new Set([
  "node_modules",
  "vendor",
  "coverage",
  "dist",
  "build",
  "out",
  "evals",
  "example",
  "examples",
  "fixture",
  "fixtures",
  "__fixtures__",
  "storybook-static",
  "playwright-report",
  "test-results",
]);
const visibleDotDirs = new Set([".github", ".agents", ".claude", ".codex", ".circleci"]);
const managers: Record<string, string> = {
  "package-lock.json": "npm",
  "npm-shrinkwrap.json": "npm",
  "pnpm-lock.yaml": "pnpm",
  "yarn.lock": "yarn",
  "bun.lock": "bun",
  "bun.lockb": "bun",
};
const fields = [
  "manifests",
  "workspaces",
  "packageManager",
  "packageManagerVersion",
  "nodeVersion",
  "typescriptVersion",
  "nestVersion",
  "nextVersion",
  "reactVersion",
  "router",
  "ui",
  "uiAliases",
  "modules",
  "moduleOwnership",
  "orm",
  "migrations",
  "protocol",
  "contracts",
  "auth",
  "tooling",
  "ci",
  "skills",
  "instructions",
  "backendRoots",
  "frontendRoots",
  "sourceRoots",
  "scripts",
  "diagnostics",
];

class Evidence {
  readonly facts: Record<string, Fact> = Object.fromEntries(
    fields.map((name) => [name, { status: "UNKNOWN", values: [], evidence: [] }]),
  );

  add(key: string, value: string, path: string) {
    const fact = this.facts[key];
    if (!fact.values.includes(value)) fact.values.push(value);
    if (!fact.evidence.includes(path)) fact.evidence.push(path);
    fact.status = "DETECTED";
  }

  finish() {
    const searchedPackages = this.facts.manifests.values.join(", ") || ".";
    for (const [name, fact] of Object.entries(this.facts)) {
      if (fact.status === "UNKNOWN") {
        const area = [
          "manifests",
          "workspaces",
          "packageManager",
          "packageManagerVersion",
          "nodeVersion",
          "typescriptVersion",
          "nestVersion",
          "nextVersion",
          "reactVersion",
          "scripts",
        ].includes(name)
          ? "package manifests, workspace declaration, lockfiles and version files"
          : "project files and declared dependencies";
        fact.evidence.push("Searched " + area + " in " + searchedPackages);
      }
      fact.values.sort();
      fact.evidence.sort();
    }
    for (const name of [
      "packageManager",
      "packageManagerVersion",
      "nodeVersion",
      "typescriptVersion",
      "nestVersion",
      "nextVersion",
      "reactVersion",
    ]) {
      if (this.facts[name].values.length > 1) this.facts[name].status = "AMBIGUOUS";
    }
  }
}

function regular(path: string) {
  return lstatSync(path, { throwIfNoEntry: false })?.isFile() === true;
}

function readObject(root: string, name: string, evidence: Evidence, yaml = false): RecordValue {
  const path = join(root, name);
  if (!regular(path)) return {};
  try {
    const text = readFileSync(path, "utf8");
    const parsed: unknown = yaml ? parseYaml(text) : JSON.parse(text);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    return record(parsed);
  } catch {
    evidence.add("diagnostics", "Could not read a configuration object", name);
    return {};
  }
}

function workspaceMember(dir: string, patterns: string[]) {
  const matches = (p: string) => posix.matchesGlob(dir, p.replace(/^\.\//, "").replace(/\/$/, ""));
  return (
    patterns.some((p) => !p.startsWith("!") && matches(p)) &&
    !patterns.some((p) => p.startsWith("!") && matches(p.slice(1)))
  );
}

function filesInProject(root: string, patterns: string[]): string[] {
  const files: string[] = [];
  function visit(dir: string) {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      const child = posix.join(dir, entry.name);
      if (entry.isFile()) {
        files.push(child);
      } else if (entry.isDirectory()) {
        if (excluded.has(entry.name) || (entry.name.startsWith(".") && !visibleDotDirs.has(entry.name)))
          continue;
        if (regular(join(root, child, "package.json")) && !workspaceMember(child, patterns)) continue;
        visit(child);
      }
    }
  }
  visit(".");
  return files.sort();
}

type Package = {
  dir: string;
  deps: Record<string, string>;
  scripts: Record<string, string>;
  nextRoots: Set<string>;
  managers: Set<string>;
};

function packageInfo(root: string, path: string, evidence: Evidence): Package {
  const dir = posix.dirname(path);
  const manifest = readObject(root, path, evidence);
  if (regular(join(root, path))) evidence.add("manifests", dir, path);
  const deps: Record<string, string> = {};
  for (const group of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
    for (const [name, version] of Object.entries(record(manifest[group]))) {
      if (typeof version !== "string") continue;
      deps[name] = version;
      const where = path + "#" + group + "." + name;
      const field = (
        {
          typescript: "typescriptVersion",
          "@nestjs/core": "nestVersion",
          next: "nextVersion",
          react: "reactVersion",
        } as Record<string, string>
      )[name];
      if (typeof field === "string") evidence.add(field, version, where);
      const orm = (
        {
          "@prisma/client": "Prisma",
          prisma: "Prisma",
          typeorm: "TypeORM",
          "@mikro-orm/core": "MikroORM",
          "drizzle-orm": "Drizzle",
          sequelize: "Sequelize",
          mongoose: "Mongoose",
        } as Record<string, string>
      )[name];
      if (typeof orm === "string") evidence.add("orm", orm, where);
      if (
        /^(?:passport(?:-.+)?|@nestjs\/(?:jwt|passport)|next-auth|@auth\/core|better-auth|@clerk\/.+|@auth0\/.+)$/.test(
          name,
        )
      )
        evidence.add("auth", name + " (declared)", where);
      if (
        /^(?:typescript|eslint|prettier|vitest|jest|supertest|cypress|playwright|@playwright\/test|dependency-cruiser|madge|turbo|nx|@biomejs\/biome|ts-jest|class-validator|zod|openapi-typescript|orval)$/.test(
          name,
        )
      )
        evidence.add("tooling", name, where);
      if (
        /^(?:@nestjs\/swagger|@nestjs\/graphql|@trpc\/(?:server|client)|openapi-typescript|orval|@graphql-codegen\/cli)$/.test(
          name,
        )
      )
        evidence.add("contracts", name + " (declared)", where);
      if (
        /^(?:@mui\/material|antd|@chakra-ui\/react|@mantine\/core|radix-ui|@radix-ui\/react-.+|tailwindcss)$/.test(
          name,
        )
      )
        evidence.add("ui", name + " (declared)", where);
    }
  }
  const engine = record(manifest.engines).node;
  if (typeof engine === "string") evidence.add("nodeVersion", engine, path + "#engines.node");
  const scripts = Object.fromEntries(
    Object.entries(record(manifest.scripts)).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string" && !!entry[1].trim(),
    ),
  );
  for (const script of Object.keys(scripts))
    evidence.add("scripts", dir + " " + script, path + "#scripts." + script);

  const pm = new Set<string>();
  if (typeof manifest.packageManager === "string") {
    const match = /^([^@\s]+)(?:@(.+))?$/.exec(manifest.packageManager);
    pm.add(match?.[1] ?? manifest.packageManager);
    if (match?.[2])
      evidence.add("packageManagerVersion", manifest.packageManager, path + "#packageManager");
    evidence.add("packageManager", match?.[1] ?? manifest.packageManager, path + "#packageManager");
  }
  for (const [file, name] of Object.entries(managers)) {
    const lock = posix.join(dir, file);
    if (!regular(join(root, lock))) continue;
    pm.add(name);
    evidence.add("packageManager", name, lock);
  }
  const nextRoots = new Set<string>([dir]);
  for (const body of Object.values(scripts)) {
    const pathArg = /\bnext\s+(?:dev|build|start)\s+["']?([\w./-]+)/.exec(body)?.[1];
    if (
      pathArg &&
      !pathArg.startsWith("-") &&
      !pathArg.startsWith("/") &&
      !pathArg.split("/").includes("..")
    )
      nextRoots.add(posix.join(dir, pathArg));
  }
  return { dir, deps, scripts, nextRoots, managers: pm };
}

function checkPhase(name: string): Check["phase"] | undefined {
  const script = name.toLowerCase().replace(/[-_]/g, ":");
  if (
    /^(?:(?:check:)?(?:typecheck|types|type:check|lint|architecture|arch|contracts?|api:contract)|(?:lint|types|architecture|contracts?):check)$/.test(
      script,
    )
  )
    return "quick";
  if (
    /^(?:compile|build(?::(?:api|web|client|server|frontend|backend))?|(?:unit|integration|e2e)(?::test)?|test(?::(?:unit|integration|int|e2e|ci|api|web|contract))?)$/.test(
      script,
    )
  )
    return "full";
}

function runnableScripts(scripts: Record<string, string>) {
  const known = new Map<string, boolean>();
  // Resolve static local package-script calls. Workspace dispatchers have a different
  // lookup context, so leave their review to the project rather than following a local alias.
  const dispatch =
    /(?:^|[\s;&|()])(?:npm|pnpm|yarn|bun)\s+(?:(?:--silent|-s)\s+)*(?:(run(?:-script)?)\s+(?:(?:--silent|-s)\s+)*)?["']?([\w.:-]+)/g;
  function allows(name: string, visiting = new Set<string>()): boolean {
    const cached = known.get(name);
    if (cached !== undefined) return cached;
    if (visiting.has(name)) return false;
    visiting.add(name);
    const body = scripts[name];
    let ok =
      Boolean(body?.trim()) &&
      !/\b(?:governance|nestjs-nextjs-ai-toolkit)\b|\bno test specified\b|(?:^|\s)--(?:fix|watch(?:All)?|updateSnapshot)(?:\s|$)/i.test(
        body,
      ) &&
      !/^\s*(?:echo\b[^;&|]*|true|:|exit(?:\s+\d+)?)\s*;?\s*$/.test(body);
    const referenced: string[] = [];
    for (const match of body.matchAll(dispatch)) {
      const target = match[2];
      if (Object.hasOwn(scripts, target)) referenced.push(target);
      else if (match[1] || target.startsWith("-") || target === "workspace" || target === "workspaces")
        ok = false;
    }
    const hooks = ["pre" + name, "post" + name].filter((hook) => Object.hasOwn(scripts, hook));
    for (const target of [...referenced, ...hooks]) {
      if (!allows(target, visiting)) ok = false;
    }
    visiting.delete(name);
    known.set(name, ok);
    return ok;
  }
  return Object.keys(scripts)
    .sort()
    .filter((name) => checkPhase(name) && allows(name));
}

function moduleEvidence(file: string, text: string, evidence: Evidence): boolean {
  if (!text.includes("@nestjs/") || !text.includes("@")) return false;
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const imports = new Map<string, string>();
  for (const node of tree.statements) {
    if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) continue;
    const module = node.moduleSpecifier.text;
    if (!/^@nestjs\/(?:common|graphql|microservices|websockets)$/.test(module)) continue;
    const bindings = node.importClause?.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) {
      for (const imp of bindings.elements)
        imports.set(imp.name.text, (imp.propertyName ?? imp.name).text);
    }
  }
  let foundModule = false;
  const http = new Set(["Get", "Post", "Put", "Patch", "Delete", "Options", "Head", "All", "Sse"]);
  for (const node of tree.statements) {
    if (!ts.isClassDeclaration(node)) continue;
    for (const member of [node, ...node.members]) {
      for (const dec of ts.canHaveDecorators(member) ? (ts.getDecorators(member) ?? []) : []) {
        if (!ts.isCallExpression(dec.expression)) continue;
        const call = dec.expression;
        const name = imports.get(call.expression.getText(tree));
        if (!name) continue;
        if (http.has(name)) evidence.add("protocol", "HTTP", file);
        if (name === "Resolver") evidence.add("protocol", "GraphQL", file);
        if (name === "GrpcMethod" || name === "GrpcStreamMethod") evidence.add("protocol", "gRPC", file);
        if (name === "WebSocketGateway") evidence.add("protocol", "WebSocket", file);
        if (name === "MessagePattern" || name === "EventPattern")
          evidence.add("protocol", "Nest microservice messages", file);
        if (name === "UseGuards") evidence.add("auth", "Nest guard usage", file);
        if (name !== "Module" || member !== node) continue;
        foundModule = true;
        const moduleName = node.name?.text ?? "(anonymous)";
        evidence.add("modules", moduleName, file);
        const options = call.arguments[0];
        if (!options || !ts.isObjectLiteralExpression(options)) continue;
        for (const prop of options.properties) {
          if (!ts.isPropertyAssignment(prop) || !ts.isArrayLiteralExpression(prop.initializer)) continue;
          const group = prop.name.getText(tree).replace(/['"]/g, "");
          if (!["imports", "providers", "controllers", "exports"].includes(group)) continue;
          const names = prop.initializer.elements.filter(ts.isIdentifier).map((ref) => ref.text);
          if (names.length)
            evidence.add("moduleOwnership", moduleName + "." + group + " = " + names.join(", "), file);
        }
      }
    }
  }
  return foundModule;
}

function scanPackage(root: string, pkg: Package, files: string[], evidence: Evidence) {
  const { dir, deps } = pkg;
  const relative = (file: string) => posix.relative(dir, file);
  for (const file of files) {
    if (/\/next\.config\.[cm]?[jt]s$|^next\.config\.[cm]?[jt]s$/.test(file))
      pkg.nextRoots.add(posix.dirname(file));
  }
  for (const file of files) {
    const local = relative(file);
    const base = posix.basename(file);
    if (base === ".nvmrc" || base === ".node-version") {
      const version = readFileSync(join(root, file), "utf8").trim();
      if (version) evidence.add("nodeVersion", version, file);
    }
    if (base === "SKILL.md" && /(?:^|\/)skills\/[^/]+\/SKILL\.md$/.test(file))
      evidence.add("skills", posix.basename(posix.dirname(file)), file);
    if (base === "AGENTS.md" || base === "CLAUDE.md") evidence.add("instructions", file, file);
    if (
      /^(?:\.github\/workflows\/[^/]+\.ya?ml|\.gitlab-ci\.ya?ml|\.circleci\/config\.ya?ml|Jenkinsfile|azure-pipelines\.ya?ml)$/.test(
        file,
      )
    )
      evidence.add("ci", file, file);
    if (/(?:^|\/)migrations?\/.+\.(?:sql|[cm]?[jt]s)$/.test(local))
      evidence.add("migrations", posix.join(dir, local.split(/(?<=migrations?)\//)[0]), file);
    if (/\.prisma$/.test(base)) evidence.add("orm", "Prisma", file);
    if (/(?:^|[.-])(?:openapi|swagger)(?:[.-]|$)/i.test(base) && /\.(?:json|ya?ml)$/.test(base)) {
      const doc = readObject(root, file, evidence, /\.ya?ml$/.test(base));
      if (typeof doc.openapi === "string" || typeof doc.swagger === "string")
        evidence.add("contracts", "OpenAPI schema", file);
    }
    if (/\.(?:graphql|gql|proto)$/.test(base))
      evidence.add(
        "contracts",
        base.endsWith(".proto") ? "Protocol Buffers files" : "GraphQL documents",
        file,
      );
    if (base === "components.json") {
      const config = readObject(root, file, evidence);
      if (
        typeof config.$schema === "string" &&
        /^(?:https?:\/\/)?ui\.shadcn\.com\//.test(config.$schema)
      ) {
        evidence.add("ui", "shadcn/ui", file);
        for (const [name, target] of Object.entries(record(config.aliases))) {
          if (typeof target === "string") evidence.add("uiAliases", name + " = " + target, file);
        }
      }
    }
    if (!runtimeSource(file)) continue;
    if (/(?:^|\/)components\/ui\/[^/]+\.[jt]sx$/.test(local))
      evidence.add("ui", "local UI components", file);
    if (deps.next) {
      for (const app of pkg.nextRoots) {
        if (!inside(file, app)) continue;
        const path = posix.relative(app, file).replace(/^src\//, "");
        const router = /^app\/(?:.*\/)?(?:page|layout|route)\.[cm]?[jt]sx?$/.test(path)
          ? "App Router"
          : /^pages\/.+\.[cm]?[jt]sx?$/.test(path)
            ? "Pages Router"
            : undefined;
        if (router) {
          evidence.add("router", router, file);
          const routePath = posix.relative(app, file);
          const front = routePath.startsWith("src/")
            ? posix.join(app, "src")
            : app !== "."
              ? app
              : local.split("/")[0];
          evidence.add("frontendRoots", front, file);
        }
      }
    }
    if (
      deps.react &&
      deps["react-dom"] &&
      !deps.next &&
      /^(?:src|client|frontend|web)\/(?:App|main|index)\.[jt]sx$/.test(local)
    ) {
      evidence.add("frontendRoots", posix.join(dir, local.split("/")[0]), file);
    }
    const segment = local.split("/")[0];
    if (
      local.includes("/") &&
      [
        "api",
        "web",
        "frontend",
        "backend",
        "src",
        "app",
        "pages",
        "shared",
        "contracts",
        "integrations",
        "components",
        "lib",
        "libs",
        "server",
        "client",
      ].includes(segment)
    ) {
      evidence.add("sourceRoots", posix.join(dir, segment), file);
    }
    if (moduleEvidence(file, readFileSync(join(root, file), "utf8"), evidence)) {
      const segments = local.split("/").slice(0, -1);
      const server = segments.findIndex((s) => ["api", "backend", "server"].includes(s));
      const back =
        server >= 0
          ? posix.join(dir, ...segments.slice(0, server + 1))
          : !deps.next
            ? posix.join(dir, segments[0] ?? ".")
            : undefined;
      if (back && back !== ".") evidence.add("backendRoots", back, file);
    }
  }
}

export function detect(root: string): ProjectProfile {
  const evidence = new Evidence();
  const manifest = readObject(root, "package.json", evidence);
  const declared = manifest.workspaces;
  const npmPatterns = strings(Array.isArray(declared) ? declared : record(declared).packages);
  const pnpmPatterns = strings(readObject(root, "pnpm-workspace.yaml", evidence, true).packages);
  const patterns = [...npmPatterns, ...pnpmPatterns];
  for (const p of npmPatterns) evidence.add("workspaces", p, "package.json#workspaces");
  for (const p of pnpmPatterns) evidence.add("workspaces", p, "pnpm-workspace.yaml");
  const files = filesInProject(root, patterns);
  const packages = files
    .filter((f) => posix.basename(f) === "package.json")
    .map((path) => packageInfo(root, path, evidence))
    .sort(
      (a, b) =>
        Number(a.dir === ".") - Number(b.dir === ".") ||
        b.dir.length - a.dir.length ||
        a.dir.localeCompare(b.dir),
    );
  const rootPackage =
    packages.find((pkg) => pkg.dir === ".") ?? packageInfo(root, "package.json", evidence);
  if (!packages.includes(rootPackage)) packages.push(rootPackage);
  const fileGroups = new Map(packages.map((p) => [p, [] as string[]]));
  for (const file of files) {
    const pkg = packages.find((p) => inside(file, p.dir));
    if (pkg) fileGroups.get(pkg)!.push(file);
  }
  for (const [pkg, group] of fileGroups) scanPackage(root, pkg, group, evidence);
  if (pnpmPatterns.length) {
    rootPackage.managers.add("pnpm");
    evidence.add("packageManager", "pnpm", "pnpm-workspace.yaml");
  }
  evidence.finish();
  const manager = evidence.facts.packageManager;
  const checks: Check[] = [];
  if (manager.status === "DETECTED" && Object.values(managers).includes(manager.values[0])) {
    const ids = new Set<string>();
    for (const pkg of packages.sort((a, b) => a.dir.localeCompare(b.dir))) {
      if (!pkg.managers.size && !rootPackage.managers.size) continue;
      for (const name of runnableScripts(pkg.scripts)) {
        const base = (pkg.dir === "." ? "" : pkg.dir + ".") + name;
        const prefix = base.replace(/[^\w.-]/g, "-");
        let id = prefix;
        for (let n = 2; ids.has(id); n++) id = prefix + "-" + n;
        ids.add(id);
        checks.push({
          id,
          cwd: pkg.dir,
          command: [manager.values[0], "run", name],
          phase: checkPhase(name)!,
        });
      }
    }
  }
  return { facts: evidence.facts, checks };
}

export function suggest(profile: ProjectProfile): Config {
  const { facts } = profile;
  const front = facts.frontendRoots?.values ?? [];
  const back = facts.backendRoots?.values ?? [];
  const candidates = unique([...(facts.sourceRoots?.values ?? []), ...front, ...back]);
  const roots = candidates.filter(
    (dir) => !candidates.some((parent) => parent !== dir && inside(dir, parent)),
  );
  const boundaries = front.flatMap((from) =>
    back
      .filter((forbid) => !inside(forbid, from) && !inside(from, forbid))
      .map((forbid) => ({ from, forbid })),
  );
  return {
    version: 1,
    checks: profile.checks,
    architecture: { roots, boundaries, cycles: roots.length > 0 },
  };
}
