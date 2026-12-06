# 三个技能如何协作

| 任务或决定 | 主责 | 与其他能力的交接 |
| --- | --- | --- |
| 确定页面面向谁、如何操作、有哪些状态、怎样通过键盘或窄屏验收 | [Page Design](../skills/page-design/SKILL.md) | 以项目现有预设、tokens 和本地组件为设计约束。具体组件 API 与框架语义查相应版本资料。涉及哪些用户能执行操作时，引用服务端定义与治理证据。 |
| 检查仓库或特定路径中已存在的质量问题，给出严重性、范围、定位和复验方式 | [Codebase Audit](../skills/codebase-audit/SKILL.md) | 优先读取已有测试与治理报告，核对输入版本及覆盖范围。把同一成因合并为一个发现，其他入口写成影响面。涉及页面可操作性时交给 Page Design 核对。 |
| 改动模块边界、业务规则、API 契约或跨端功能 | [Fullstack Governance](../skills/fullstack-governance/SKILL.md) | 统一 48 条 ARC、BUS、API、INT 的定义及证据。治理 CLI 可提供结构、契约和项目命令结果，业务行为与语义仍需要对应证据。 |
| 需求澄清、计划、TDD、执行与交付流程 | 项目已启用的 Superpowers | 将本次发现和检查结果写进既有计划、审查或交付。三个内置技能都可按意图单独调用。 |
| 框架或组件的调用方式 | 项目锁定版本的 NestJS、Next.js、React 与 shadcn/ui 资料 | 优先核对包版本、Router、仓内组件及配置。可用时使用相应上游 Skill。React 性能建议的 Vercel Skill 应注明发布者。 |

例如，调度页显示可取消而 API 返回 409 时，先由治理核对订单状态的权威定义。审计记录一项影响调度员的发现，给出读取和写入路径。页面设计据此说明禁用、拒绝或刷新状态。若另一个状态的写入守卫本身有错，即便同属一个模块、引用同一业务规则，也要分别记录两项并各自复测。联合审查在结论或覆盖说明中标明参与技能和代码所有者。独立的键盘焦点缺陷单独记录并用 Tab、Enter、Space 验证。

**证据随结论传递。** 给出项目版本、初始条件、命令与退出状态，或路径与符号、关键结果和覆盖缺口。静态阅读、浏览器实测、HTTP 实测各自支持不同的结论。上游技能、浏览器、Git 历史或现成 CLI 不可用时，仍可检查已有资料，并在相应结论处写明限制。

**范围与发布。** 三个内置技能共享 Toolkit 的发布与项目启用方式，同时支持 Claude Code 与 Codex：`governance skills --write` 默认同时链接到 `.agents/skills/` 和 `.claude/skills/`，Codex 用 `$名称` 调用，Claude Code 用 `/名称` 或由模型自动触发。Superpowers、官方框架技能和 Next 随包文档沿用项目已有版本；本 Toolkit 的运行包仅包含自有入口及适配资料。来源与设计决策见 [Page Design 映射](PAGE-DESIGN.md) 和 [Codebase Audit 映射](CODEBASE-AUDIT.md)。[确认范围的会话](https://chatgpt.com/share/6b15ae20-c76c-83ec-b1d9-c195338df07f) · [Codex 技能格式](https://developers.openai.com/codex/skills/) · [Agent Skills 规范](https://agentskills.io/specification) · [Superpowers](https://github.com/obra/superpowers)
