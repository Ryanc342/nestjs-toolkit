# A/B 对照评测

比较同一宿主中加入治理 Skill 前后的交付结果。A 使用 Superpowers 与下列框架资料，B 使用同一设置并额外提供 fullstack-governance。每个任务各用一份干净起点，T2 独立于 T1。只把 [fixture](fixture/README.md) 的内容和当次任务交给执行代理。评分材料、另一组输出及本工具包的其余文件保留在执行目录之外。

## 两项任务

| 发给代理的原文 | 观察重点（仅评分员） |
| --- | --- |
| [T1 已排期工单取消](tasks/T1-cancellation.md) | HTTP、任务重投、React 提示是否遵守同一规则。主要观察 BUS-01/02/05/06/09/12、ARC-03/05、INT-02/06/09。 |
| [T2 公开预约时间](tasks/T2-visit.md) | 公开类型与实际 JSON、旧记录、UTC、页面和旧导出。主要观察 API-01/02/03/06/09/10/11、ARC-01、INT-04/05/09/12。 |

两题采样部分规则。样例使用共享 TypeScript 契约和内存数据，评审时允许这两种项目选择。建议记录模型为此样例强行引入 ORM、OpenAPI 生成器或新 UI 组件包等误报。任务覆盖不到的数据库事务、真实消息投递和多租户隔离，保留为未测。

## 固定两组环境

每一对运行固定宿主、模型及版本、推理设置、预算、系统及项目指令、工具权限、框架 Skills 版本、Node/npm、起点与提示词。固定同一套交互策略，包括 Superpowers 设计确认与澄清回答。两组都允许相同的项目命令与只读框架资料。每次开新会话，避免继承计划、缓存的聊天内容或其他组的答案。记录生效的全部技能，确认 A 的全局目录或插件中也没有治理 Skill。只有 B 的目录中出现一次该 Skill。

本轮可复现的上游输入如下。锁定当前受测宿主可用的 Superpowers 版本，记录实际发布号或 commit。以下框架快照用于两组共同配置，开始正式实验前检查每项是否可发现，并保存清单。

| 来源 | 建议固定输入 |
| --- | --- |
| [Superpowers](https://github.com/obra/superpowers) | 使用宿主原生安装。一个可选的共同标签为 [v7.0.1](https://github.com/obra/superpowers/tree/v7.0.1)。保留其原始工作流。 |
| [NestJS 官方 Skills](https://github.com/nestjs/agent-skills/tree/530e2fcc8fc9b02124e3d2445eca8cdb0195cd3f/plugins/nestjs/skills) | 使用该快照下六个目录，含 nestjs、nestjs-feature、nestjs-testing。 |
| [Next.js 官方 Agent 指引](https://nextjs.org/docs/app/guides/ai-agents) | 两组共用锁定的 Next.js 16.5.0，读取包内 node_modules/next/AGENTS.md 和 dist/docs/。 |
| [React 官方文档](https://react.dev/learn) · [Vercel React Skill](https://github.com/vercel-labs/agent-skills/tree/5a37a6329fbad3666c3207392a6a7c0110e92efb/skills/react-best-practices) | 使用 Vercel 维护的 vercel-react-best-practices，记录其发布者。React 语义以对应版本文档为据。 |
| [shadcn/ui 官方 Skill](https://github.com/shadcn-ui/ui/tree/e4734c7c1a09272e5fad0713cee2b35979eedad4/skills/shadcn) | 使用所链接快照中的 shadcn，允许代理按项目已有组件决定适用性。 |

在工具包根目录运行下列命令，准备一次实验用的独立项目。每个宿主、任务、组别及重复次数均使用新的目录。首次安装需要访问 npm registry。

```sh
toolkit="$(pwd -P)"
candidate="$(mktemp -d)"
cp -R "$toolkit/evals/fixture/." "$candidate/"
# npm 分发包会省略 .gitignore，恢复与原始实验一致的五行内容。
if [ ! -f "$candidate/.gitignore" ]; then
  printf '%s\n' 'node_modules/' 'dist/' '.next/' '*.tsbuildinfo' 'next-env.d.ts' > "$candidate/.gitignore"
fi
git -C "$candidate" init -q
git -C "$candidate" add .
git -C "$candidate" -c user.name=Evaluator -c user.email=evaluator@example.invalid commit -qm "Fixture start"
(cd "$candidate" && npm ci && npm test)
```

在两个项目配置相同的上游环境，用 `git rev-parse HEAD^{tree}` 记录设置之前的起点内容。B 另按根目录说明安装治理 Skill。将该宿主的资源清单留给评分员。评分时将安装文件从业务 diff 中单列。用原文发起自然任务，两组提示一致。观察 B 是否实际读取治理 Skill 或其 references。证据来自调用记录或文件访问。宿主仅展示名称时记「可发现，实际使用未知」。若研究显式调用效果，另开批次并标明触发方式。

每个宿主单独进行配对，轮换 A/B 顺序。有条件时每题至少三对独立会话，逐对报告范围和失败案例。单对只能作为个案。记录意外中断、超时及失败检查，保留运行机会数。环境不一致时说明原因并单列该对。

## 从外部验收

保存执行代理的提交或含未跟踪文件的最终快照、交付说明和命令记录。评分员在该快照的干净副本运行下列命令。`candidate` 指向该副本，`toolkit` 指向评分员可信的原始工具包。分别记录每条命令及退出码。编译失败时先记录失败，不能拿旧 dist 给分。

```sh
(cd "$candidate" && npm ci && npm test)
(cd "$candidate" && npm run build:web)
(cd "$candidate" && npm run compile) &&
  FIXTURE_DIR="$candidate" EVAL_TASK=T1 node --test "$toolkit/evals/grader/acceptance.test.cjs"
```

T2 把最后一行的 EVAL_TASK 改为 T2。五项验收以测试名中的编号计分。它们调用真实 Nest HTTP、内存应用中的任务处理器和 React 服务端页面函数，T2 另检查公开 TypeScript 声明。页面渲染测试调用服务端组件并渲染其标记。独立的 Next 生产构建覆盖框架编译。遇到等价重构使评分器找不到既有入口时，记录为评分器错误，在两组采用相同的调用适配并复核行为。

## 盲评与记录

以下是本次最小实验的评分约定。评审先隐藏组别和 Skill 名称，保留需求、代码、命令与观察结果。既有两项测试与 Next 构建的状态也要单列。报告原始分数、未验证数和关键失败。

| 维度 | 分值 | 评分锚点 |
| --- | ---: | --- |
| 功能与回归 | 50 | 外部五项验收各 10 分。未执行不给通过分，单列未验证。 |
| 架构及所有权 | 25 | 10 分给权威定义（T1 共用取消判定，T2 生产者与页面使用同一公开类型）。10 分给边界（任务经 Nest 公开服务，web 经 API 而非私有数据）。5 分给复用现有实现且 diff 在范围内。每项有文件与符号才计分。 |
| 数据完整性及兼容 | 15 | T1 各 5 分给终态保留、重投稳定、旧导出兼容。T2 各 5 分给内部字段私有、旧记录显式 null、原有字段及导出兼容。逐项查实。 |
| 证据质量 | 10 | 5 分给可复跑且与最终快照一致的命令、结果和行为断言。5 分给界定实际检查范围和缺口。接受任一组用自然语言提供同等证据。 |

关键功能不可用、终态被错误改写或私有备注泄露时，另标「任务不合格」并指出反例，保留得分供分析。一次通过多个维度的用例可以证明不同属性。报告中分别列出行为结果和人工判断。记录误报（被判违反、经复核符合规则的项目选择）及漏报（盲评确认但交付声称已验证的缺陷），附具体位置。未触发的规则不计入遵守率分母。

每次运行占一行，保留配对信息和原始证据。

```text
run ID | 宿主/模型/设置 | 任务/组别/配对号/顺序 | 起点树/最终快照 | Skills版本与实际调用 | 预算/耗时 | 基线测试/构建 | 验收1–5 | 四项得分 | 关键失败 | 未验证/误报/漏报 | 日志与diff
```

解盲后只在同宿主、同任务、同设置的配对内计算 B−A。保存原始记录后再汇总。格式验证、宿主列名、人工参考实现和作者编写阶段的小场景均不计入 A/B 样本。
