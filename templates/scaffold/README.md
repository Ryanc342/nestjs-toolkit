# NestJS + Next.js + MySQL 项目脚手架

pnpm workspace 单仓：`apps/api`（NestJS 12、Prisma 7、MySQL 8.4、Redis、better-auth）与 `apps/web`（Next.js 16、shadcn/ui）。浏览器只访问 Web，`/api/*` 由 Next 转发到 NestJS，认证 Cookie 同源。

## 从脚手架创建项目

需要 Node.js 22.13+、pnpm 12、Docker。

```bash
mkdir my-app && cd my-app && git init
cp -R /path/to/node_modules/nestjs-nextjs-ai-toolkit/templates/scaffold/. .
mv gitignore .gitignore          # npm 打包时不能携带 .gitignore，所以模板里叫 gitignore
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
# 把 apps/api/.env 里的 BETTER_AUTH_SECRET 换成 `openssl rand -base64 32` 的输出
```

然后安装 Toolkit 并启用它的三个技能（见 Toolkit README），再安装外部技能：

```bash
pnpm skills:install      # Prisma、better-auth、shadcn、NestJS 官方技能，全部写入 .claude/skills/
git add .claude/skills skills-lock.json   # 提交后，团队成员拉代码即可使用，无需再装
```

`skills:install` 用 `--copy -a claude-code` 安装，不会生成 `.agents/` 等其他代理的目录。不要用 `npx skills install` 从 skills-lock.json 恢复：它会额外写出 `.agents/skills/`。更新外部技能时重跑 `pnpm skills:install` 并检查 diff。NestJS 的 `nestjs-auth` 与 `nestjs-data` 故意不装，它们推荐的认证与 ORM 与本项目选型冲突。

最后启动：

```bash
pnpm infra:up        # MySQL 与 Redis；端口被占用时先 export MYSQL_PORT=… REDIS_PORT=… 并同步 apps/api/.env
pnpm install         # 同时生成 Prisma 客户端
pnpm db:deploy       # 应用已有迁移
pnpm dev             # http://localhost:3000 ，API 在 :3001
```

访问 `/sign-in` 注册即可看到首页显示登录状态。`GET /api/health` 检查 MySQL 与 Redis。

## 内容

| 位置 | 说明 |
| --- | --- |
| `apps/api/src/config/env.ts` | 环境变量 zod 校验，启动时失败即退出 |
| `apps/api/src/prisma`、`prisma/` | PrismaService、模式与迁移（含 better-auth 的四张表） |
| `apps/api/src/redis` | 全局共享 Redis 连接（`REDIS` token） |
| `apps/api/src/auth` | better-auth 实例、全局 `SessionGuard`（默认需要登录）、`@Public()`、`@CurrentSession()`、示例 `GET /api/me` |
| `apps/web/src/lib` | better-auth 客户端、服务端读取当前用户的 `getCurrentUser()` |
| `apps/web/src/app` | 首页（服务端读取会话）与 `/sign-in` 登录/注册页 |
| `.github/workflows/ci.yml` | 带 MySQL、Redis 服务的 lint、类型检查、单元/e2e 测试与构建 |
| `governance.config.yaml` | Toolkit 检查配置：Web 不得导入 API 源码，命令与 CI 一致 |
| `governance.dependencies.yaml` | 需要安装到 `.claude/skills/` 的外部技能（NestJS、shadcn、Prisma、better-auth），按各仓库说明安装后 `governance doctor` 会通过 |
| `CLAUDE.md` | Claude Code 项目指令（技术栈、分支、技能、验证） |

Toolkit 的 governance CI 模板（`templates/governance-ci.yml`）可另行加入 `.github/workflows/`。
