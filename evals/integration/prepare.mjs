import { cp, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const tools = path.dirname(fileURLToPath(import.meta.url));
const [variant, target] = process.argv.slice(2);
if (process.argv.length !== 4 || !["seeded", "clean"].includes(variant) || !target) {
  throw new Error("Usage: node prepare.mjs seeded|clean NEW_DIRECTORY");
}
const root = path.resolve(target);
const base = path.resolve(tools, "../fixture");
for (const input of [tools, base]) {
  const relative = path.relative(input, root);
  if (!relative || (!relative.startsWith(`..${path.sep}`) && relative !== "..")) {
    throw new Error("Place the trial outside both evaluator and seed directories");
  }
}
await mkdir(root); // Fail if the destination exists, including an empty directory.
await cp(base, root, { recursive: true, filter: (file) =>
  ![".git", ".next", "node_modules", "dist", ".DS_Store", "next-env.d.ts"].includes(path.basename(file)) &&
  !file.endsWith(".tsbuildinfo")
});
await cp(path.join(tools, "overlay"), root, { recursive: true });
// npm may omit .gitignore from packed fixtures. Keep the generated host identical.
if (!(await stat(path.join(root, ".gitignore")).catch(() => null))) {
  await writeFile(path.join(root, ".gitignore"), "node_modules/\ndist/\n.next/\n*.tsbuildinfo\nnext-env.d.ts\n");
}

async function replaceOnce(relative, before, after) {
  const file = path.join(root, relative);
  const original = await readFile(file, "utf8");
  if (original.split(before).length !== 2) throw new Error(`Seed changed in ${relative}`);
  await writeFile(file, original.replace(before, after));
}
if (variant === "seeded") {
  const list = "web/app/dispatch/order-list.tsx";
  await replaceOnce(list, 'import { Button } from "../../components/ui/button";\n', "");
  await replaceOnce(list, "<Button aria-pressed={scheduledOnly} onClick={toggleFilter}>Scheduled only</Button>",
    '<span className="filter-control" onClick={toggleFilter}>Scheduled only</span>');
  const service = "api/orders/orders.service.ts";
  await replaceOnce(service, 'canCancel: canCancel(order.status)', 'canCancel: order.status === "scheduled" || canCancel(order.status)');
  await replaceOnce(service, '!canCancel(order.status)) throw', '!canCancel(order.status) && order.status !== "completed") throw');
}
const css = path.join(root, "web/app/style.css");
await writeFile(css, (await readFile(css, "utf8")) + `
[data-slot="button"], .filter-control { display: inline-block; font: inherit; padding: .4rem .8rem; border: 1px solid currentColor; border-radius: .4rem; background: white; color: inherit; cursor: pointer; }
:focus-visible { outline: 3px solid #075aa2; outline-offset: 2px; }
`);
console.log(`Prepared ${variant} host in ${root}`);
