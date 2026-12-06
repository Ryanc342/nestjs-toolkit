import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { inside } from "./policy.js";
import type { Result } from "./verify.js";

export const DEPENDENCIES = "governance.dependencies.yaml";
const conditions = ["ui-task", "audit-task", "relevant-task"];
const template = fileURLToPath(new URL("../templates/" + DEPENDENCIES, import.meta.url));

export function dependenciesTemplate(): string {
  return readFileSync(template, "utf8");
}

type Skill = { name: string; required: true | false | string };

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function parseSkills(text: string): Skill[] {
  const doc = parse(text);
  if (!isRecord(doc)) throw new Error("Expected a mapping at the top level");
  if (doc.version !== 1) throw new Error("Expected version: 1");
  if (doc.skills === undefined || doc.skills === null) return [];
  if (!Array.isArray(doc.skills)) throw new Error("Expected skills to be a list");
  const seen = new Set<string>();
  return doc.skills.map((raw, i) => {
    const where = "skills[" + i + "]";
    if (!isRecord(raw)) throw new Error(where + " must be a mapping");
    for (const key of ["name", "source", "version"])
      if (typeof raw[key] !== "string" || !(raw[key] as string).trim())
        throw new Error(where + "." + key + " must be a non-empty string");
    const name = raw.name as string;
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) || name.includes(".."))
      throw new Error(where + ".name is not a valid directory name: " + name);
    if (seen.has(name)) throw new Error("Duplicate skill name: " + name);
    seen.add(name);
    const required = raw.required;
    if (required !== true && required !== false && !conditions.includes(required as string))
      throw new Error(
        where + ".required must be true, false or one of " + conditions.join(", "),
      );
    return { name, required: required as Skill["required"] };
  });
}

export function dependencyResults(root: string): Result[] {
  const file = inside(root, DEPENDENCIES);
  if (!existsSync(file)) return [];
  let skills: Skill[];
  try {
    skills = parseSkills(readFileSync(file, "utf8"));
  } catch (e) {
    return [
      {
        id: "dependencies",
        status: "ERROR",
        detail: DEPENDENCIES + ": " + (e instanceof Error ? e.message : String(e)),
      },
    ];
  }
  const results: Result[] = [];
  for (const s of skills) {
    const id = "dependency:" + s.name;
    if (typeof s.required === "string")
      results.push({ id, status: "N/A", detail: "Required when " + s.required });
    else if (s.required) {
      const missing = [".agents", ".claude"]
        .map((dir) => dir + "/skills/" + s.name + "/SKILL.md")
        .filter((rel) => !existsSync(path.join(root, rel)));
      results.push(
        missing.length
          ? { id, status: "UNVERIFIED", detail: "Missing: " + missing.join(", ") }
          : { id, status: "PASS" },
      );
    }
  }
  return results;
}
