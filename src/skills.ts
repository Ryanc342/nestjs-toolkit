import {
  existsSync,
  lstatSync,
  mkdirSync,
  readlinkSync,
  realpathSync,
  symlinkSync,
  unlinkSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inside } from "./policy.js";

const names = ["fullstack-governance", "page-design", "codebase-audit"] as const;
const bundled = fileURLToPath(new URL("../skills/", import.meta.url));
type State = "available" | "active" | "conflict";

function inspect(destination: string, source: string): State {
  const stat = lstatSync(destination, { throwIfNoEntry: false });
  if (!stat) return "available";
  if (stat.isSymbolicLink() && existsSync(destination) && realpathSync(destination) === source)
    return "active";
  return "conflict";
}

function packageSkills(root: string): string {
  const current = realpathSync(bundled);
  for (let dir = root; ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, "node_modules", "nestjs-nextjs-ai-toolkit", "skills");
    if (existsSync(candidate) && realpathSync(candidate) === current) return candidate;
    if (dir === path.dirname(dir)) return bundled;
  }
}

// Claude Code discovers project skills here.
export const SKILLS_DIR = ".claude/skills";

export function bundledSkills(root: string, write: boolean) {
  // Package managers can move versioned store directories when updating the stable package link.
  const installed = packageSkills(root);
  const dir = inside(root, SKILLS_DIR);
  const items = names.map((name) => {
    const source = realpathSync(path.join(bundled, name));
    if (!lstatSync(path.join(source, "SKILL.md")).isFile()) throw new Error("Missing bundled entry: " + name);
    const target = path.join(dir, name);
    return { name, source, target, state: inspect(target, source) };
  });
  const conflict = items.some((item) => item.state === "conflict");
  if (write && !conflict) {
    const created: { target: string; link: string; ino: number }[] = [];
    try {
      for (const item of items) {
        if (item.state === "active") continue;
        mkdirSync(dir, { recursive: true });
        const link = path.relative(realpathSync(dir), path.join(installed, item.name));
        try {
          symlinkSync(link, item.target, "dir");
          created.push({ target: item.target, link, ino: lstatSync(item.target).ino });
        } catch (error) {
          if (
            (error as NodeJS.ErrnoException).code !== "EEXIST" ||
            inspect(item.target, item.source) !== "active"
          )
            throw error;
        }
        item.state = "active";
      }
    } catch (error) {
      for (const { target, link, ino } of created.reverse()) {
        const stat = lstatSync(target, { throwIfNoEntry: false });
        if (stat?.isSymbolicLink() && stat.ino === ino && readlinkSync(target) === link) unlinkSync(target);
      }
      throw error;
    }
  }
  return {
    command: "skills",
    status: conflict ? "ERROR" : "PASS",
    exitCode: conflict ? 2 : 0,
    detail: conflict
      ? "Existing skill conflicts with the bundle. Compare the listed project entry before choosing which version to keep."
      : write
        ? "Bundled skills active in this project"
        : "Bundled project skills preview",
    skills: items.map(({ name, state }) => ({ name, state, path: SKILLS_DIR + "/" + name })),
  };
}
