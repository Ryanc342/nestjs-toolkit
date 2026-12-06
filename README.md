# NestJS + Next.js AI Coding Toolkit 0.4.0

面向使用 NestJS、Next.js、React 和 shadcn/ui 的 Claude Code 项目。一个 npm 包包含三个可独立调用的技能和治理 CLI。项目可以沿用已安装的 Superpowers、官方框架指导和自己的检查脚本。技能正文、参考资料和模板随包分发。

## 在项目中启用

需要 Node.js 22.13 或以上。把交付的安装包放进目标项目的 `vendor/`，在项目根目录执行以下命令。

```bash
npm install --save-dev ./vendor/nestjs-nextjs-ai-toolkit-0.4.0.tgz
./node_modules/.bin/governance skills --write
```

第二条命令一次启用三个技能。它在 `.claude/skills/` 创建指向已安装包的相对链接，有冲突则一个都不写入。打开新的 Claude Code 会话后可直接调用下表中的技能。先查看变更可运行 `./node_modules/.bin/governance skills`。版本升级时更新同一个 npm 包，已有链接会指向新的内容。将包、锁文件和项目链接一起提交，其他开发者执行 `npm ci` 后即可使用。包以本地 tgz 分发。

| 想完成的任务 | 在 Claude Code 中输入（也可由模型按描述自动触发） |
| --- | --- |
| 按现有 shadcn 预设、组件和设计令牌设计页面，审查键盘操作和响应式布局 | `/page-design 检查工单筛选页在窄屏和键盘操作下能否完成派工。` |
| 审计仓库或指定业务路径，给出可复查的发现及覆盖缺口 | `/codebase-audit 审计取消工单从 HTTP 入口到任务消费者的路径，按影响报告证据。` |
| 开发或评审跨模块功能，核对业务资格、API 契约及所有消费者 | `/fullstack-governance 给工单增加取消功能，检查 API、任务与 UI 的一致性。` |

如已有同名技能目录，命令会列出冲突路径并在写入前停止。先比较、保留本地定制，将要替换的旧目录妥善迁移后可重试。若项目另有名称不同但功能相似的通用技能，可在任务中显式指定上表入口。仓库若保留自行维护的技能副本，可直接查阅安装包里的相应目录。[技能职责与协作](docs/SKILLS.md)

## 新项目脚手架

`templates/scaffold/` 是已跑通的 pnpm + Turborepo 单仓：NestJS 12 + Prisma 7 + MySQL 8.4 + Redis + better-auth（`apps/api`），Next.js 16 + shadcn/ui（`apps/web`），含 docker compose、带 MySQL/Redis 服务的 CI、Claude Code 项目指令和 governance 配置。新项目从这里起步，步骤见 [脚手架 README](templates/scaffold/README.md)。

## 项目指令与依赖清单

`templates/CLAUDE.md` 是给不从脚手架起步的已有项目用的入口指令模板（脚手架自带一份同内容并补全了命令的 `CLAUDE.md`），含技术栈决定表、分支约定、技能入口、规则冲突优先级、子代理约束和验证命令。复制到项目根目录后补全技术栈与验证命令。

可选的 `governance.dependencies.yaml`（模板见 `templates/governance.dependencies.yaml`）记录已整合并验证过的外部技能。`governance doctor` 会检查每个 `required: true` 的技能是否存在于 `.claude/skills/<name>/SKILL.md`，缺失时为 UNVERIFIED。没有该文件则跳过。

## 启用治理检查

```bash
./node_modules/.bin/governance detect
./node_modules/.bin/governance init --dry-run
```

检查预览里的源码范围和命令。首次配置可运行 `governance init --write`，已有配置可直接运行 `governance doctor` 与 `governance verify --save`。此处的 `governance` 均指项目本地可执行文件。使用两个新增技能无需先创建治理配置。

| 材料 | 用途 |
| --- | --- |
| [Page Design 适配](docs/PAGE-DESIGN.md) · [Codebase Audit 适配](docs/CODEBASE-AUDIT.md) | 来源版本、依赖与能力映射 |
| [CLI 手册](docs/CLI.md) · [CI 接入](docs/CI.md) | 项目配置、退出码、变更影响、历史基线、CI 与证据失效 |
| [覆盖说明](docs/COVERAGE.md) · [48 条治理规则](policies/catalog.json) | 内置检查、项目测试与语义审查的覆盖范围 |
| [发布验收](VERIFICATION.md) · [集成评测](evals/integration/README.md) | 安装、兼容性、行为样例、复验方法与范围 |
| [历史 Codex 对照](evals/results/codex-2026-12-07/REPORT.md) | 初版治理技能的两道成对试验（0.4.0 及以前兼容 Codex，现仅作历史记录） |

源码附 TypeScript 实现、测试和发布脚本。在源码根目录运行 `npm ci`、`npm test`、`npm pack`。再用 `npm run test:release -- --tarball /absolute/path/to/package.tgz` 验证生成的安装包。
