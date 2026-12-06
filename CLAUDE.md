# nestjs-nextjs-ai-toolkit 开发指令

本仓库是给 NestJS + Next.js 项目用的 Claude Code 工具包：一个本地分发的 npm 包，含 `governance` CLI、三个技能和项目模板。本仓库本身不是业务应用。只在 Claude Code 中开发和使用，不再支持 Codex（`.agents/`、`AGENTS.md`、`$技能名` 都不要再引入）。

## 目录

| 路径 | 内容 |
| --- | --- |
| `src/*.ts` | CLI 源码（TypeScript，NodeNext ESM），编译到 `dist/`（不入库） |
| `skills/<name>/` | 随包分发的三个技能：`fullstack-governance`、`page-design`、`codebase-audit`。`governance skills --write` 把它们链接到目标项目的 `.claude/skills/` |
| `policies/catalog.json` | 48 条治理规则（ARC/BUS/API/INT 各 12 条），与 `skills/fullstack-governance/references/*.md` 必须一一对应 |
| `templates/` | 复制到目标项目的 `CLAUDE.md`、`governance.dependencies.yaml`、governance CI 工作流 |
| `templates/scaffold/` | 新项目脚手架（NestJS + Prisma + MySQL + Redis + better-auth / Next.js + shadcn）。`gitignore` 必须保持这个名字（npm 打包会丢掉 `.gitignore`），不要提交 `node_modules`、`.env`、`src/generated` |
| `tests/*.test.mjs` | `node --test` 测试，跑的是编译后的 `dist/cli.js` |
| `scripts/release-smoke.mjs` | 对打好的 tgz 做安装冒烟 |
| `evals/` | 夹具项目与集成评测；`release-evidence/`、`evals/results/` 是历史证据，不要改 |
| `docs/`、`README.md`、`VERIFICATION.md` | 用户文档与发布验收记录 |

## 命令

- 安装：`npm ci`（Node ≥ 22.13）
- 构建：`npm run build`
- 测试：`npm test`（先构建再跑全部测试）
- 打包：`npm pack`
- 发布冒烟：`npm run test:release -- --tarball /绝对路径/nestjs-nextjs-ai-toolkit-<版本>.tgz`

改脚手架时不要在 `templates/scaffold/` 里直接安装依赖：复制到草稿目录，按其 README 起服务，跑 `pnpm install --frozen-lockfile`、`pnpm db:deploy`、`pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm test:e2e`、`pnpm build` 全部通过后再拷回（含更新后的 `pnpm-lock.yaml`）。`tests/scaffold.test.mjs` 校验 CI、环境变量、governance 配置与模板指令保持一致。

改了 `src/` 之后必须跑 `npm test`；改了打包内容（`skills/`、`templates/`、`package.json` 的 `files`）还要打包并跑发布冒烟。

## 分支与提交

- 日常开发在 `develop` 或从它切出的 `feat/*`、`fix/*` 分支；完成后合回 `develop`。
- `main` 只接收从 `develop` 发起的发布 PR，不直接在 `main` 上提交。
- 提交信息沿用 Conventional Commits（`feat:`、`fix:`、`docs:`、`chore:`，可带 scope）。

## 约定

- 文档和技能正文用中文；CLI 输出、代码标识符、测试名用英文。
- CLI 退出码是对外契约：0 通过，1 有发现或检查失败，2 配置/工具错误，3 未验证或证据过期。改动时同步 `docs/CLI.md` 和测试。
- 技能目录名、`SKILL.md` frontmatter 的 `name` 和 `src/skills.ts` 里的 `names` 保持一致；新增技能要同时更新这三处、`docs/SKILLS.md` 和 `README.md` 的入口表。
- 修改规则 ID 或参考文件时同步 `policies/catalog.json`（发布冒烟会校验对应关系）。
- 不为通过测试而放宽断言、删除测试或用 `any`、`@ts-ignore` 掩盖类型错误。
- 不提交 `dist/`、`*.tgz`、`node_modules/`。

## 发布

1. 在 `develop` 上更新 `package.json` 版本、`README.md` 中的安装包文件名。
2. `npm test` → `npm pack` → `npm run test:release -- --tarball <tgz>`。
3. 在 `VERIFICATION.md` 顶部记录版本、tgz 的 SHA-256、测试与冒烟结果，以及在 Claude Code 中实际加载技能的检查。
4. 从 `develop` 向 `main` 开 PR，合并后打 tag。
