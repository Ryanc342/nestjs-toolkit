// Summarize the Toolkit's own resolver output within an explicitly recorded inventory.
import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

async function main() {
  const { values } = parseArgs({ options: { scope: { type: "string" } } });
  if (!values.scope)
    throw new Error(
      "--scope must name a JSON array of in-scope TypeScript/JavaScript files",
    );
  const list = JSON.parse(readFileSync(values.scope, "utf8"));
  if (
    !Array.isArray(list) ||
    list.some(
      (p) =>
        typeof p !== "string" ||
        !/\.[cm]?[jt]sx?$/i.test(p) ||
        path.isAbsolute(p) ||
        p.split("/").some((segment) => ["..", ".", ""].includes(segment)),
    )
  )
    throw new Error("--scope expects repository-relative source file paths");
  const nodes = [...new Set(list)].sort(),
    root = realpathSync(".");
  if (!nodes.length) throw new Error("Empty source inventory");
  let modulePath;
  try {
    const require = createRequire(path.join(root, "package.json"));
    modulePath = require.resolve(
      "nestjs-nextjs-ai-toolkit/dist/architecture.js",
    );
  } catch {
    modulePath = fileURLToPath(
      new URL("../../../dist/architecture.js", import.meta.url),
    );
  }
  const { analyzeArchitecture } = await import(pathToFileURL(modulePath));
  const analysis = analyzeArchitecture(root, {
    roots: nodes,
    boundaries: [],
    cycles: true,
  });
  const imports = new Map(nodes.map((p) => [p, new Set()])),
    consumers = new Map(nodes.map((p) => [p, new Set()]));
  let outside = 0;
  for (const { from, to } of analysis.edges) {
    if (!imports.has(from) || !imports.has(to)) {
      outside++;
      continue;
    }
    imports.get(from).add(to);
    consumers.get(to).add(from);
  }
  const limitations = [...analysis.limitations];
  if (outside)
    limitations.push(
      outside +
        " resolved edges touch files outside the inventory and were excluded from metrics.",
    );
  const edgeCount = analysis.edges.length - outside;
  const measureReach =
    nodes.length <= 1500 && nodes.length * edgeCount <= 6_000_000;
  if (!measureReach)
    limitations.push(
      "Reach and propagation omitted for this graph size. Direct degree counts remain available.",
    );
  let total = 0;
  const files = nodes.map((p) => {
    let reaches = null;
    if (measureReach) {
      const visited = new Set([p]);
      for (const source of visited)
        for (const next of consumers.get(source)) visited.add(next);
      reaches = visited.size - 1;
      total += reaches;
    }
    return {
      path: p,
      fanIn: consumers.get(p).size,
      fanOut: imports.get(p).size,
      consumerReach: reaches,
    };
  });
  return {
    nodes: nodes.length,
    edges: analysis.edges.filter(
      (e) => imports.has(e.from) && imports.has(e.to),
    ),
    files,
    fractionOfOtherFilesReached:
      measureReach && nodes.length > 1
        ? total / (nodes.length * (nodes.length - 1))
        : null,
    runtimeCycleEvidence: analysis.findings.filter((f) => imports.has(f.file)),
    limitations,
  };
}
try {
  console.log(JSON.stringify(await main(), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
