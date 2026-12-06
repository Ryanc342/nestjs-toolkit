# 项目指令

## 常用命令

| 用途 | 命令（在仓库根目录） |
| --- | --- |
| 启动 MySQL 与 Redis | `pnpm infra:up`（端口冲突时设置 `MYSQL_PORT` / `REDIS_PORT`） |
| 安装依赖 | `pnpm install`（同时生成 Prisma 客户端） |
| 新建 / 应用迁移 | `pnpm db:migrate` / `pnpm db:deploy` |
| 开发 | `pnpm dev`（Web :3000，API :3001） |
| 检查 | `pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm test:e2e`、`pnpm build` |

## 技术栈

以下选择已确定。替换或新增基础设施前先向用户确认，不要自行引入同职责的库。

| 方面 | 选择 | 说明 |
| --- | --- | --- |
| 仓库结构 | pnpm workspace + Turborepo：`apps/api`、`apps/web` | 只用 pnpm，`pnpm-lock.yaml` 入库 |
| 后端 | NestJS 12（ESM、Vitest、oxlint） | 见 `apps/api/CLAUDE.md` |
| 前端 | Next.js 16 App Router + React 19 + shadcn/ui（base-nova 预设）+ Tailwind CSS 4 | 见 `apps/web/AGENTS.md`（由 Next 维护） |
| 数据库 | MySQL 8.4 | `utf8mb4`，以 UTC 存储时间，金额用 `Decimal` |
| ORM 与迁移 | Prisma 7（`@prisma/adapter-mariadb`） | 迁移文件入库；生产只用 `prisma migrate deploy` |
| 缓存 / 限流 | Redis 8（ioredis） | 全应用共用 `REDIS` 连接；新增队列时用 `@nestjs/bullmq` 并复用 `REDIS_URL` |
| 认证 | better-auth（邮箱密码），挂在 NestJS `/api/auth` | 会话以 MySQL 为准、Redis 缓存；最终授权在 NestJS 服务端判定 |
| 前后端通信 | Next rewrites 把 `/api/*` 转发到 NestJS | 浏览器只访问 Web 源，Cookie 同源；Web 不得导入 `apps/api` 源码 |
| 配置与密钥 | `@nestjs/config` + zod 启动校验 | `.env` 不入库，变量同步到 `.env.example` 与 CI |
| API 契约 | 待定（建议 `@nestjs/swagger` 生成 OpenAPI，Web 用生成类型） | 引入前先确认 |
| 日志与可观测 | 待定 | 引入前先确认 |
| 测试 | Vitest 单元测试；e2e 用真实 MySQL 与 Redis | |
| 本地环境 / CI | `docker compose`；GitHub Actions 带 MySQL、Redis 服务 | |

## 开发流程

- 使用 Superpowers 组织需求梳理、设计、计划、实现和验证。按原有流程处理需要确认的设计与计划。
- 日常开发在 `develop` 分支或从它切出的功能分支进行；`main` 只接收从 `develop` 合并的发布。不直接向 `main` 提交。

## 技能入口

| 场景 | 技能 | 调用 |
| --- | --- | --- |
| 跨端业务规则、模块边界、API 契约 | `fullstack-governance` | `/fullstack-governance` 或自动触发 |
| 设计或审查页面 | `page-design` | `/page-design` 或自动触发 |
| 明确要求的代码质量审计 | `codebase-audit` | `/codebase-audit` 或自动触发 |

外部技能（NestJS、shadcn、Prisma、better-auth 官方技能）装在 `.claude/skills/`，清单见 `governance.dependencies.yaml`。它们与上表冲突或与本项目技术栈冲突时，按下方优先级以项目决定为准，例如不要按框架技能的建议换用 `@nestjs/authentication`、TypeORM 或 Drizzle。

## 规则冲突优先级

按以下顺序处理冲突，靠前的优先：

已批准的项目需求 > 项目架构与治理规则 > Superpowers > 自研治理与设计技能 > 官方框架技能 > 模型默认知识

这只是项目层面的约定，不改变平台安全策略。遇到冲突时只记录，不降低标准。

## 子代理约束

写计划时，把适用的规则 ID、允许修改的范围和必须运行的验证命令写进 Superpowers 计划的 Global Constraints 和任务说明，传给子代理。

## 验证

- 治理检查：`./node_modules/.bin/governance check`，交付前运行 `./node_modules/.bin/governance verify`。
- 交付前在根目录运行 `pnpm lint`、`pnpm typecheck`、`pnpm test`；改动涉及数据库、认证或接口时再运行 `pnpm test:e2e`（需 `pnpm infra:up`）和 `pnpm build`。
- 交付时列出实际运行的检查和结果，并注明未验证的行为。

## 禁止绕过检查

- 不为通过检查而放宽规则、删除检查、扩大基线或修改配置范围。
- 不跳过 hooks，不用 `any`、`@ts-ignore` 之类写法掩盖类型错误。
- 检查无法运行或证据过期时，如实报告，不报告为通过。
