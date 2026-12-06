# Codebase Audit 的来源与适配

Toolkit 内置的 [Codebase Audit](../skills/codebase-audit/SKILL.md) 面向主动发起的全库健康审计。一次完整报告保留 Q01–Q34 六类检查。项目小、缺少 Git 历史、测不到浏览器或暂时离线时，仍可给出有边界的报告。逐条方法及判断证据见[检查目录](../skills/codebase-audit/references/items.md)。

## 来源快照

审阅对象是指定本地仓库 `/Users/ryan/Projects/laravel-superpowers` 的 `.ai/skills/quality-check/`。审阅时 HEAD 为 `4c2429590456d01799210ed9be8bddeaf27e5b4e`，该子树的 Git 对象为 `723eb945d2f8186b99e9200a5a377f4026ff1522`，工作树中的源技能与该快照一致。`.agents/skills/quality-check` 和 `.claude/skills/quality-check` 均为指向同一目录的链接。三个脚本和方法已针对目标环境重写。本 Toolkit 从内置目录加载，运行期间无需原仓库。[上游固定版本](https://github.com/Ryanc342/laravel-superpowers/tree/4c2429590456d01799210ed9be8bddeaf27e5b4e/.ai/skills/quality-check)

| 原始材料 | 对应内置能力及取舍 |
| --- | --- |
| `SKILL.md`、`references/scope.md`、`scripts/scope.php` | 根据 workspace、项目约定、组件别名和本地变更确定范围。保留模板来源、生成文件、shadcn 预设与本地改写的区分。保留工具、锁文件、测试、迁移各自的取证用途。替换硬编码的 Laravel 路径和固定模板分支。 |
| `1-hygiene.md` Q01–Q05 | 文件/函数体量、分支与嵌套、多职责、死代码、命名歧义。按项目范围比较。把 Nest 注入、Next 文件路由和注册入口纳入可达性判断。 |
| `2-history.md` Q06–Q09、`scripts/history.php` | 保留相对 churn、热点、返工候选、显式 revert、近期删除比率。内置 Node/Git 程序按提交取证，首次运行与浅克隆分别处理，候选需回看补丁。 |
| `3-architecture.md` Q10–Q16、`scripts/deps.php` | 复用 Toolkit TypeScript 解析器。保留变更传播、共同演进、跨层调用、入度/出度、职责、运行时环和有依据的架构漂移。静态导入与 DI、事件及运行时契约分开核对。 |
| `4-duplication.md` Q17–Q18 | 保留独立业务权威与平行实现的判定。用同一输入比较两个入口。生成类型、UI 提示、适配器和有意实现的映射各按用途判断。 |
| `5-tests.md` Q19–Q22 | 保留业务断言、稳定选择器、随机失败、实现耦合。使用本项目已经锁定的测试工具和正常用户入口，保留种子、环境、模拟边界和实测结果。 |
| `6-long-term.md` Q23–Q34 | 保留小版本、跨主版本、无使用依据的依赖、升级回归、维护状态，以及以证据为前提的防御性安全、迁移影响、约束一致、逐行查询和表设计。Q28/Q29 只用于审阅优先级。Q30 按原版本列出十类，不凭告警数推断风险。 |
| `report-template.md` | 面向所有者的简短说明，工程人员可复核的证据，34 项状态，部分覆盖，单次运行内稳定定位，复查驳回及同因合并。审计默认在聊天交付，保存报告遵守项目习惯和用户要求。 |

相关仓库材料包括 `.ai/guidelines/project.md` / 生成的 `AGENTS.md`、`composer.json`、`package.json`、测试初始化、架构预设、SessionStart/Stop 钩子与模板路径/提交约定。还查阅了 `tests/Unit/QualityCheck{Skill,Scope,History,Deps,Snippets}Test.php` 对上游行为的约束，重点是路径归属、动态语言边、聚合度量、只读与报告完整性。上游技能本身没有通过运行时 API 导入其他 Agent Skills。

## 依赖处理

| 上游直接或间接使用 | Toolkit 中的处理 |
| --- | --- |
| Git、PHP 运行时与 Shell、awk/sort/grep/xargs 和临时工作目录 | Git 和 Node 是内置历史程序的运行环境，使用参数数组与 NUL 分隔路径。Markdown 方法可在普通源码目录中执行。目录范围使用经核对的 JSON 路径清单。 |
| `nikic/php-parser` 5、Composer autoload、dependency-cruiser 18.9.0 + TypeScript 5.9.3 | PHP 名字解析及 Inertia 规则已移除。架构度量调用 Toolkit 已打包的 TypeScript 模块图，同一条 ARC 发现可直接引用。使用单独拷出的技能时仍可按导入和注册关系人工追踪。 |
| lizard 1.26.0（uvx 或 Python Docker）、knip 6.49.0、jscpd 5.4.3 | 保留复杂度、死代码和复制线索的用途。已有项目工具可以提供数据，无须启动 Docker 或临时安装这些包。缺少专门工具时记录采用的人工样本及未覆盖范围。 |
| shipmonk/dead-code-detector 1.4.2 + PHPStan，shipmonk/composer-dependency-analyser 1.8.4，Laravel/Pest/PHPUnit/Pint/Artisan/Fortify/Eloquent/Inertia/Wayfinder | 替换为本项目框架入口、已配置 TypeScript 检查、Nest 模块/路由/守卫、Next 路由、schema/migration 和真实持久层。审计不要求 PHP、Composer 或 Laravel 测试数据库。 |
| npm/Composer 当前版本与 advisory、GitHub 元数据、生命周期资料 | 使用项目允许的注册表/官方公告或已有带日期的锁定快照。离线不下载工具，时效性缺口保留在对应条目；需要上传私有包元数据时遵守项目约束。 |
| Vitest、Pest、专用数据库锁与浏览器、原项目 `composer check`、Vite+ 格式化管道及 Stop 钩子 | 查已有 Jest/Vitest、supertest、浏览器测试、ORM 测试或等价命令。实测使用隔离的项目环境。审计不安装生命周期钩子、不启动数据库或隐式运行修复命令。 |
| `develop`、`template/main`、六个并行代理、自动建立并合并报告分支 | 保留快照、历史基线和分工能力。改为当前审计范围的只读快照、实际存在且有关联的继承来源、可单代理完成。分支、提交及报告写入遵守任务授权。 |

## AI 编程通病与分工

把审计问题直接落在已有条目。Q04 检查假成功的占位实现和不可达路径。Q12/Q14/Q16 检查 Nest 跨模块写库、遗漏运行时 DTO 验证、服务器数据进入客户端、过大的客户端边界、冗余 state/effect 及缓存错误。Q17/Q18 用边界输入区分重复业务规则与有意复用，涵盖重复组件和项目设计令牌。Q19/Q22 判断只验证模拟值、状态码或内部调用次数的测试是否错过真实业务结果。Q30/Q32 复核权限、并发事务和持久约束，Q33 要求数据证明 N+1 的运行代价。每项以现有项目约定、代码路径或实测为依据。规则不依赖判断代码出自人工还是 AI。

Superpowers 负责工作流程。官方框架资料解释安装版本的 API 与惯例。Page Design 负责界面任务及视觉/交互评估。Fullstack Governance 维护 ARC/BUS/API/INT 规则与例外。Codebase Audit 引用已有证据，在全库范围合并重复问题、检查历史和测试有效性。例如退款第 30 天在前后端得到不同值，记作一次 Q17，保留两个符号、相同输入和治理项关联。[Nest 验证机制](https://docs.nestjs.com/techniques/validation) · [Next 渲染边界](https://nextjs.org/docs/app/getting-started/server-and-client-components) · [React Effect 指引](https://react.dev/learn/you-might-not-need-an-effect) · [OWASP 2025 分类](https://owasp.org/Top10/2025/)

## 测量边界

内置历史测量只涵盖给出的路径和可见提交。改名按删除及新增计算，变更行数以 Git numstat 为准，删除行是否属于同一行无法由此确认。静态图通过解析器获取可识别的模块导入及再导出，有动态引用时列明缺口。体量、重复、相关性与框架警告都可挑选值得阅读的路径；确认业务影响需要条目要求的证据。具体调用、降级策略和报告字段见[取证方法](../skills/codebase-audit/references/evidence.md)及[报告格式](../skills/codebase-audit/references/report.md)。
