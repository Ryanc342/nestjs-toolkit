# 项目指令

<!-- 复制到项目根目录后，补全标注「项目填写」的部分，删除不适用的行。 -->

## 技术栈

先确认下表，再开始写业务代码。已定的写明版本；待定的保留「待定」，遇到相关任务时先向用户确认，不要自行引入。

| 方面 | 选择 | 说明 |
| --- | --- | --- |
| 仓库结构 | （项目填写，如 pnpm workspace + Turborepo：`apps/api`、`apps/web`、`packages/*`） | 包管理器只用一种，锁文件入库 |
| 后端 | NestJS（项目填写版本） | |
| 前端 | Next.js App Router + React + shadcn/ui（项目填写版本） | |
| 数据库 | MySQL 8.x（项目填写小版本） | 字符集 `utf8mb4`，时区统一 UTC 存储 |
| ORM 与迁移 | 待定（Prisma / TypeORM / Drizzle） | 只用一种；迁移文件入库，禁止在生产用 schema 自动同步 |
| 缓存 / 队列 | 待定（如 Redis + BullMQ） | |
| 认证与授权 | 待定 | 最终授权判定在 NestJS 服务端 |
| API 契约 | 待定（如 `@nestjs/swagger` 生成 OpenAPI，前端用生成类型） | |
| 配置与密钥 | 待定（如 `@nestjs/config` + 启动时校验） | `.env` 不入库，提供 `.env.example` |
| 日志与可观测 | 待定 | |
| 测试 | 待定（单元、集成用真实 MySQL、E2E） | |
| 本地环境 | 待定（如 `docker compose` 起 MySQL） | |

## 开发流程

- 使用 Superpowers 组织需求梳理、设计、计划、实现和验证。按原有流程处理需要确认的设计与计划。
- 日常开发在 `develop` 分支或从它切出的功能分支进行；`main` 只接收从 `develop` 合并的发布。不直接向 `main` 提交。

## 技能入口

| 场景 | 技能 | 调用 |
| --- | --- | --- |
| 跨端业务规则、模块边界、API 契约 | `fullstack-governance` | `/fullstack-governance` 或自动触发 |
| 设计或审查页面 | `page-design` | `/page-design` 或自动触发 |
| 明确要求的代码质量审计 | `codebase-audit` | `/codebase-audit` 或自动触发 |

## 规则冲突优先级

按以下顺序处理冲突，靠前的优先：

已批准的项目需求 > 项目架构与治理规则 > Superpowers > 自研治理与设计技能 > 官方框架技能 > 模型默认知识

这只是项目层面的约定，不改变平台安全策略。遇到冲突时只记录，不降低标准。

## 子代理约束

写计划时，把适用的规则 ID、允许修改的范围和必须运行的验证命令写进 Superpowers 计划的 Global Constraints 和任务说明，传给子代理。

## 验证

- 治理检查：`./node_modules/.bin/governance check`，交付前运行 `./node_modules/.bin/governance verify`。
- （项目填写）在此列出本项目自己的启动、测试、构建和 lint 命令，以及每条命令的工作目录。
- 交付时列出实际运行的检查和结果，并注明未验证的行为。

## 禁止绕过检查

- 不为通过检查而放宽规则、删除检查、扩大基线或修改配置范围。
- 不跳过 hooks，不用 `any`、`@ts-ignore` 之类写法掩盖类型错误。
- 检查无法运行或证据过期时，如实报告，不报告为通过。
