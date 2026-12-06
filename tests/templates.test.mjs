import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("there is no Codex AGENTS template", () => {
  assert.equal(existsSync(new URL("../templates/AGENTS.md", import.meta.url)), false);
});

test("CLAUDE template is standalone with the sections in order and the full priority chain", () => {
  const text = read("templates/CLAUDE.md");
  assert.ok(!text.includes("@AGENTS.md"));
  const headings = [...text.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
  assert.deepEqual(headings, ["技术栈", "开发流程", "技能入口", "规则冲突优先级", "子代理约束", "验证", "禁止绕过检查"]);
  assert.match(text, /\| 数据库 \| MySQL/);
  assert.ok(!/\$(fullstack-governance|page-design|codebase-audit)/.test(text), "no Codex invocation syntax");
  assert.ok(
    text.includes(
      "已批准的项目需求 > 项目架构与治理规则 > Superpowers > 自研治理与设计技能 > 官方框架技能 > 模型默认知识",
    ),
  );
});

test("CODEBASE-AUDIT doc has no local absolute paths", () => {
  assert.ok(!read("docs/CODEBASE-AUDIT.md").includes("/Users/"));
});
