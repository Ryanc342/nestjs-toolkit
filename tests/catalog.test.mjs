import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = (name) => readFileSync(new URL(name, root), "utf8");
const catalog = () => JSON.parse(read("policies/catalog.json"));
const references = {
  ARC: "architecture",
  BUS: "business-logic",
  API: "api-contract",
  INT: "feature-integration",
};

test("all 48 policy IDs resolve to their original reference and evidence levels", () => {
  const { rules } = catalog();
  assert.equal(rules.length, 48);
  assert.equal(new Set(rules.map((rule) => rule.id)).size, 48);
  for (const [prefix, section] of Object.entries(references)) {
    const path = "skills/fullstack-governance/references/" + section + ".md";
    const doc = read(path);
    for (let i = 1; i <= 12; i++) {
      const id = prefix + "-" + String(i).padStart(2, "0");
      const rule = rules.find((row) => row.id === id);
      assert.ok(rule?.title, id);
      assert.equal(rule.reference, path, id);
      const row = doc.split("\n").find((line) => line.startsWith("| " + id + " |"));
      assert.ok(row, id);
      const levels = row
        .split("|")[3]
        .trim()
        .match(/^([DBS](?:\/[DBS])*)/)[1]
        .split("/");
      assert.deepEqual(rule.levels, levels, id);
    }
  }
});

test("every evidence level has a scoped provider and only designated findings claim direct enforcement", () => {
  const { providers, rules } = catalog();
  const attached = [];
  for (const rule of rules) {
    assert.deepEqual(new Set(rule.evidence.map((item) => item.level)), new Set(rule.levels), rule.id);
    for (const item of rule.evidence) {
      const provider = providers[item.provider];
      assert.ok(provider, item.provider);
      assert.ok(["builtin", "project", "review"].includes(provider.kind));
      assert.ok(item.scope.trim(), rule.id);
      if (item.level === "S") assert.equal(provider.kind, "review", rule.id);
      if (item.level === "B") assert.equal(provider.kind, "project", rule.id);
      if (item.role === "finding") {
        assert.equal(provider.findingRule, rule.id);
        assert.equal(provider.kind, "builtin");
        attached.push(rule.id);
      } else assert.equal(item.role, undefined);
    }
  }
  assert.deepEqual(attached.sort(), ["API-11", "API-12", "ARC-03", "ARC-04"]);
});
