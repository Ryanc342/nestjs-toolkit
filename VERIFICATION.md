# Toolkit 验证记录

## 未发布（develop）：仅支持 Claude Code

尚未打包验收。相对 0.4.0 的变化：移除 Codex 支持，`skills` 只写 `.claude/skills`，`--agent` 选项删除；`doctor` 的依赖检查只看 `.claude/skills`；`templates/AGENTS.md` 删除，`templates/CLAUDE.md` 改为独立完整指令并加入技术栈决定表；codebase-audit 示例脚本路径改为 `.claude/skills/...`。新增 `templates/scaffold/`（NestJS 12 + Prisma 7 + MySQL 8.4 + Redis 8 + better-auth 1.7 / Next.js 16 + shadcn/ui），依赖清单加入 Prisma 与 better-auth 官方技能。发布前按本文件既有方法重新打包、跑 `npm test` 与 `npm run test:release`，并在此补记结果。下方 0.4.0 及更早记录保持原样，作为历史。

## 0.4.0 双宿主技能与项目指令模板

2026-12-07，macOS arm64。验收对象为本地打包的 tgz，未发布到公共 npm。

| 项目 | 结果 |
| --- | --- |
| 安装包 SHA-256 | `587d6adbba64ec6a039af09b3b7feb9c0710386156461176419a61efedfe7335`（nestjs-nextjs-ai-toolkit-0.4.0.tgz） |
| 源码测试 | `npm test` 92/92 通过。 |
| 发布冒烟 | `npm run test:release -- --tarball <tgz>` 退出 0。空项目安装后，`skills --write` 同时启用 `.agents/skills` 与 `.claude/skills` 各三项，重装后链接仍指向包内技能。夹具项目的 detect、init、doctor、check、verify、baseline 与 CI 工作流各步退出码符合预期。验证中发现冒烟脚本仍按 0.3.0 的三条输出断言，已改为六条（两个宿主各三项），并确认 `.claude` 在启用前不存在。 |
| Claude Code 版本 | 2.1.337 |
| 接入实测一：技能注册表 | 在临时 git 项目中安装 tgz，运行 `governance skills --write`，复制 `templates/CLAUDE.md` 与 `templates/AGENTS.md`；另在 FC-Chatbot 根目录重复。两处均运行 `claude -p "ok" --output-format stream-json --verbose --max-turns 1`（Claude Code 2.1.337），`init` 事件的 `skills` 与 `slash_commands` 两个数组都列出 fullstack-governance、page-design、codebase-audit。 |
| 接入实测二：项目指令 | `claude -p "Quote the heading of the rule-priority section from the project instructions."` 退出 0，引用 `## 规则冲突优先级`，并指出位于 AGENTS.md 第 15 行。CLAUDE.md 只含 `@AGENTS.md` 引用，据此推断是经该引用读到了 AGENTS.md（模型回答的间接证据，不是加载日志）。 |

实测一读取的是 Claude Code 在 `init` 事件中给出的技能注册表，不依赖模型自述。

本记录在打包之后提交，已打包的 tgz 不含本节；本节所述 tgz 的 SHA-256 即上表所列值。

未测项：自然触发率（任务中技能是否被自发调用）、有无工具包的对照实验。

## 0.3.0 三技能整合

本版发布结果随源码保存在 `release-evidence/REPORT.md`。该记录按已打包 tgz 的 SHA-256 对应具体交付文件，包含真实 Codex 会话、独立运行的 HTTP/浏览器检查与平台测试。历史版本的结果单列在下方。

| 复验项 | 方法 |
| --- | --- |
| 技能格式与安装 | 对 skills 下三个目录分别运行 Agent Skills 格式校验。使用 npm 安装发布包，执行 `governance skills --write` 后检查 Codex 的项目技能清单。再次 npm ci 后核对三个入口及内部文件。 |
| 治理与安装回归 | 在源码目录运行 `npm ci`、`npm test`、`npm pack`。用 `npm run test:release -- --tarball /absolute/path/to/package.tgz` 从空项目安装，检查配置预览/写入、各退出码和 CI 工作流 Bash。 |
| 单技能、联合评审与对照 | 按[集成评测](evals/integration/README.md)生成独立项目。分别审查页面、取消业务流程、两个范围的组合、正常实现和无关任务。核对每项发现、证据、误报和使用的技能。 |
| 独立行为核查 | 用评测中的 oracle 对两个版本实际调用 Nest HTTP、启动 Next，并在浏览器操作同一页面。对比后端状态、公开响应和键盘交互。 |

这些用例衡量具体项目上的行为和结论。长期质量提升需独立的多项目重复实验。

## 0.2.0 发布验收

2026-12-07。验收对象为本地分发的 npm 安装包及配套源码。范围包括项目画像、七个 CLI 命令、48 条规则的证据目录、Codex Skill 和 CI 模板。测试依据是实际输出、退出码和交付文件内容。

| 检查 | 实际结果 |
| --- | --- |
| 工具自身的构建与测试 | macOS arm64（Node 26.4.0）和 Debian Linux arm64 容器（Node 22.13.1）分别从源码编译并运行完整测试。两边均为 66/66，无跳过。 |
| 安装与项目适配 | 在干净目录安装 tgz，检查可执行入口、Skill、四份参考、规则目录与工作流。对独立工单样例从锁文件安装依赖。detect 找到 npm、App Router 及项目脚本。init 预览不写文件，显式创建配置，doctor 通过。 |
| 全栈验证 | 安装后的 verify 执行样例自己的 TypeScript 编译、两个 Nest HTTP/任务测试和 Next.js 生产构建。初次构建和后续重复运行都能完成。生成的 Next 声明与构建缓存不会将干净输入误判为改动。 |
| 违规、兼容与历史基线 | 越界导入和循环依赖有命名测试。另用样例复核了扫描目录外的显式起点。check 和 verify 均能定位该起点导入的禁用目标，并退出 1。测试覆盖破坏性 OpenAPI 变更与重新生成产物漂移。本地历史架构例外可以显式建立或缩减。新增违规继续失败，比较可信 base 可发现新增例外或检查脚本变更。 |
| 影响与新鲜度 | 实测工单契约改动能定位服务、导出和页面消费者。另测已删除和重命名目标、别名与旧提交图。保存报告后增加新源码得到退出 3。过期结果、配置错误与检查失败分别有断言。 |
| CI 命令贯通 | 两个平台执行了随安装包提供的工作流 Bash，模拟 PR 事件并调用真实安装的 CLI。干净项目退出 0，植入 ARC-03 后退出 1，对应 JSON 写到项目外。同一套源码测试还覆盖缺少报告时的回退路径。 |
| Codex 接入 | Codex CLI 0.172.0 的独立会话在样例项目读取已安装的新版 Skill，实际运行本地 doctor 和 verify。两条命令均退出 0。交付说明区分了已完成的架构、编译、测试和构建，未配置的契约检查及未验证的业务语义。Agent Skills 格式校验通过。 |

## 使用边界

该版本可在上述运行环境和已验证范围内安装使用。GitHub 托管服务的实际作业调度、分支保护和 artifact 上传需要目标仓库接入权限，本轮验证到工作流脚本及报告文件。Windows 原生运行和业务系统真实数据库、队列、鉴权设施的覆盖取决于后续环境验证。未发布到公共 npm。

CLI 内置检查能直接产生 ARC-03、ARC-04、API-11、API-12 发现。剩余规则通过项目脚本、行为测试和有出处的审查取得证据。所有自动检查通过时，仍会单列 semanticReview 为 UNVERIFIED。长期代码质量提升按用户安排另行评估。

## 复核命令

在源码包根目录用 npm ci、npm test、npm pack 产生安装包，再运行 npm run test:release，并通过 --tarball 指向该 tgz。脚本在临时目录安装并检查退出码 0、1、2、3，完成后清理临时项目。运行环境需能访问 npm 依赖并允许本机监听端口。实际部署方式及 CI 步骤见 [CLI 手册](docs/CLI.md) 和 [CI 手册](docs/CI.md)。

## 历史记录 · Skill 0.1

2026-12-07，macOS arm64，Node 26.4.0，npm 11.17.0。工作区未识别出现有工具包，本次使用独立项目目录。仓库内的可安装资源为一个 Skill 和四个参考文件，外部验收仅针对两项工单任务。

### Skill 与宿主

| 检查 | 实际结果 |
| --- | --- |
| 格式 | skills-ref 0.1.1 的 `agentskills validate` 和本机 Skill 创建工具的 quick_validate.py 均以 0 退出。`agentskills read-properties` 解析出 fullstack-governance 和字符串版本 0.1。 |
| 规则映射 | 提取原研究会话的 48 个 ID，对照四个参考表。每组从 01 到 12，未见缺号、重号、跨组或缺证据列。逐行对照主题与原定义。入口可解析到全部四个文件。 |
| Codex CLI 0.172.0 | 在临时项目放入 .agents/skills 后，app-server 的 skills/list 返回一个同名、路径匹配、已启用的 repo Skill。相同查询在空项目返回零个匹配项。同一进程的 plugin/list 返回 Superpowers 已安装、已启用。 |
| Claude Code 2.1.337 | 在临时项目放入 .claude/skills 后，控制协议 initialize 的 commands 返回同名命令。空项目中匹配数为零。另一次加载本机原版 Superpowers 7.0.2 时，同时列出了 fullstack-governance 和 superpowers:using-superpowers。 |
| 作者场景试读 | 两个独立上下文回答了同一个限时 PATCH 交付问题。未读 Skill 的回答已经指出旧 typecheck、空值语义及消费者未知。读过 Skill 的回答另列出了规则 ID、真实 HTTP 响应与契约比对、空值及缺省值的请求样本。每种情况一次，仅作措辞与可读性检查。 |

宿主检查只初始化并查询可用资源，没有给 Claude Code 或 Codex CLI 布置实现任务。没有验证自然触发率、完整 Superpowers 工作流或模型实现质量。上述两次试读也未装载正式 A/B 实验的框架基线。

### 可运行样例

公共起点的 Git tree 为 `e0ed6f4808b01dcbf0f3068579d69a89747dd90e`，含 19 个文件。package-lock.json 的 SHA-256 为 `e890aff16243c44c236199130a595fd996abec3b60b1e31090c539483b815d20`。

| 在独立副本中实际运行 | 观察结果 |
| --- | --- |
| 从干净副本运行 npm ci 与 npm test | 安装成功，TypeScript 编译成功，原有测试 2/2 通过。覆盖 HTTP 取消与已完成工单的任务跳过行为。 |
| npm run build:web | Next.js 16.5.0 生产构建退出 0，生成动态路由 /orders/[id]。 |
| 原始起点，T1 外部验收 | 2/5 通过。T1.1–T1.3 分别在已排期工单的 HTTP、任务和页面提示上失败。 |
| 原始起点，T2 外部验收 | 1/5 通过。T2.1、T2.2、T2.3、T2.5 分别在带时间的响应、旧记录 null、页面渲染、公开类型上失败。 |
| 独立手工参考补丁，T1 | 服务端判定覆盖已排期状态，任务与页面读取同一能力字段。原有测试 2/2、T1 外部验收 5/5 通过。 |
| 独立手工参考补丁，T2 | 在公开契约与序列化器加入必有且可空的时间，页面根据其渲染。原有测试 2/2、T2 外部验收 5/5 通过。 |

手工补丁仅用于校准验收，交付的 [fixture](evals/fixture/README.md) 保留原始起点。样例包含真实 Nest HTTP 入口、内存任务处理器、Next 页面和一个本地定制的 shadcn 风格 Badge。页面行为通过服务端渲染验证。本次未运行浏览器端到端测试、shadcn CLI、真实数据库、消息代理、并发负载或多租户检查。

以上为实现对照实验开始前的校准记录。随后在 Codex 上完成两道任务各一对 A/B 运行，共四份独立交付。[Codex 对照报告](evals/results/codex-2026-12-07/REPORT.md)
