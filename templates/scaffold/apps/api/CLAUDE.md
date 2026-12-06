# apps/api（NestJS 12）

- 项目是 ESM：相对导入以 `.js` 结尾，没有 `__dirname`（用 `import.meta.dirname`），测试跑在 Vitest 上（`vi.fn()`）。
- NestJS 版本可能比模型知识更新，文档索引见 https://docs.nestjs.com/llms.txt 。引入新库前先看是否有官方 `@nestjs/*` 包。
- 入口：`src/main.ts` 创建应用，`src/bootstrap.ts` 做 HTTP 配置（e2e 测试复用）。所有路由在 `/api` 前缀下。
- 数据库：Prisma 7 + MySQL，模式在 `prisma/schema.prisma`，客户端生成到 `src/generated/prisma`（不入库）。只通过 `PrismaService` 访问数据库；改模式后运行 `pnpm db:migrate` 并提交迁移。生产只用 `pnpm db:deploy`。
- Redis：注入 `REDIS` token 复用同一连接，不要另建客户端。
- 认证：better-auth 挂在 `/api/auth/*`，在 JSON body parser 之前（见 `bootstrap.ts`）。全局 `SessionGuard` 默认要求登录，公开路由加 `@Public()`；用 `@CurrentSession()` 取当前会话。授权判断在服务端完成。
- 配置：新增环境变量时同时改 `src/config/env.ts`、`.env.example` 和 CI 的 `env`。
- 测试：单元测试与源码同目录 `*.spec.ts`（`pnpm test`）；`test/*.e2e-spec.ts` 需要真实 MySQL 与 Redis（`pnpm test:e2e`）。
