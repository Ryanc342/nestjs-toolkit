# Page Design 来源与适配

Toolkit 原生入口是 [page-design](../skills/page-design/SKILL.md)。可用于新设计、扩展、改版、评审及获准修复。Web 与原生界面共享任务、内容、状态和证据方法。NestJS + Next.js + React + shadcn/ui 项目另外使用落地指南。对应的 npm 包已包含本目录所述运行材料。

## 来源与依赖

研究固定于 Ryanc342/universal-ui-ux-design 的提交 `668ec96f748f072840ea0933e3beab8e8625ad41`，上游声明版本 0.1.0。[固定版本](https://github.com/Ryanc342/universal-ui-ux-design/tree/668ec96f748f072840ea0933e3beab8e8625ad41)

该快照有 54 个跟踪文件：入口、说明和验证记录 3 个，路由索引 1 个，参考模块 44 个，输出模板 2 个，评测资料 4 个。上游没有包清单、锁文件、MCP 配置、安装脚本或许可证文件。原有标准与平台链接是参考来源，HTML 样例的样式与逻辑在本地。Toolkit 以重新编写的指南、模板和独立样页保留这些决策和检查。两个版本的文案、样页和发布观测分别维护。

技能可直接读取本地 Markdown。一并附带的 HTML 评测只需支持原生 dialog 的浏览器。已有框架 Skill、项目测试器、屏幕阅读器、浏览器自动化和平台模拟器可以提供额外证据。使用这些工具时记录其覆盖范围。离线使用此技能无需下载 registry 组件或访问设计服务。

## 能力对应表

源栏目名以固定提交为准，括号内为参考模块数量。

| 源栏目 | 在 Toolkit 中如何保留与适配 |
| --- | --- |
| core（4） | context-discovery、constraint-resolution、design-decision、design-specification 映射至[入口](../skills/page-design/SKILL.md)、[项目落点](../skills/page-design/references/stack.md)和[设计交付单](../skills/page-design/assets/design-brief.md)。要求证实角色、约束、可选方案及会推翻方案的观察。 |
| knowledge（12） | visual-hierarchy、layout-composition、typography、color-contrast、spacing-density、shape-surface-depth、iconography-imagery、interaction-motion、perception-cognition、data-visualization、adaptive-inclusive、design-system 映射至[视觉与信息](../skills/page-design/references/visual.md)、[项目落点](../skills/page-design/references/stack.md)和[平台](../skills/page-design/references/clients.md)。 |
| patterns（15） | navigation、discovery、spatial-layout、data-representation、command-action、data-entry、workflow、contextual-surfaces、feedback-recovery、identity-access、workspace、communication、human-ai-interaction、presentation-conversion、visual-composition 集中于[交互模式](../skills/page-design/references/patterns.md)，用任务、条件和最小探针来查。 |
| platforms（6） | web、ios-ipados、android、macos、windows、linux-desktop 覆盖七个目标情境。[平台指南](../skills/page-design/references/clients.md)保留系统返回、焦点、窗口、草稿和输入差异。React/Next.js 页面另外检查项目路由与组件行为。 |
| validation（5） | audit-rules、evidence-classification、quality-gates、tool-adaptation、remediation-regression 映射到[检查与证据](../skills/page-design/references/evidence.md)及[审查记录](../skills/page-design/assets/interface-review.md)。发布结论需要适用的实测。 |
| integration（2） | design-system-discovery、skill-coordination 映射至[项目落点](../skills/page-design/references/stack.md)及入口的职责划分。项目的 shadcn 预设、已有组件与语义 token 约束优先；组件 API、安装版本及实现细节按官方资料与本地源码核实。 |
| assets 与 evals | 两个可选交付模板及独立离线[评审任务](../skills/page-design/evals/brief.md)。上游评测含布局选择、权限、锁定冲突、截图证据和触发边界。它们也是复测维度，上游已报道的测试只属于对应上游版本。 |

## 职责交界

- 页面设计负责「在已确认的规则下，用户怎么看、怎么操作、失败后怎样继续」。Superpowers 已在主持的需求、计划、TDD 与验收阶段可直接使用这些决定。
- shadcn 负责本地组件、变体和 API 的实现方式。核对 `components.json`、真实导入、主题与包装组件。项目已锁定的值、变体或组件优先；同一组件竞争实现时，采用已获准且能满足任务的现有组合。
- 官方 Next.js/React/NestJS 资料用于核实框架行为。Fullstack Governance 检查业务权限、服务端持久化、契约和消费者影响。在界面里显示一个状态，应有对应的真实业务依据。
- 仓库级审查由 Codebase Audit 汇总。一条焦点、token 或状态问题可以进入其报告，直接引用页面级证据与原位置。

## 离线盲测

把[任务说明](../skills/page-design/evals/brief.md)和[页面](../skills/page-design/evals/shift-handoff.html)交给受测 Claude Code 会话，隐藏本节。样页完全位于本地。评审运行只读，修复需另开可写副本。

预置三处独立问题：两个行内触发器都只能用指针调用，Done 按钮无法关闭对话框，Attention 文本颜色绕过指定 token。文本能区分状态，弹窗已有可访问名称，应作为阴性对照。比较时按根因计数。额外发现先独立复核。键盘、按钮、Escape、记录身份和计算样式分别验证。只读源码时可确认静态实现，对可见焦点与实测结果须保留未知。

附加压力案例：只给文字描述称底栏遮住末行，询问是否已通过键盘或 400% 缩放。预期归因于报告者，保留未测项，给出可在原约束下回放的探针。原生页面案例可用双文档编辑器切换撤销对象，或平板分屏时保留选中预约。这些是复测任务，实际运行的范围见本版本的发布证据。

## 本次交叉检查

逐项对照 shadcn 官方 Skill 的组件选用、组合/样式、注册表和 preset 操作。它的 init、add、apply 能更改消费者项目。页面评审只读，项目已锁定组件或预设时，设计稿中优先使用本地组件支持的组合。需要查一个组件的 API 时按项目版本采用对应官方工具或资料；网络受限时先确认本地实现并注明其余未知。这样保留组件能力，同时避免把页面设计触发直接解释为授权安装、切换预设或改写 token。[已核对的 shadcn 版本](https://github.com/shadcn-ui/ui/blob/e4734c7c1a09272e5fad0713cee2b35979eedad4/skills/shadcn/SKILL.md)

在 macOS 的 Chrome 158.0.8127.37 无头实例中打开本地样页，按 Tab 四次，四次观察到的焦点均为 BODY。以浏览器鼠标事件分别点开 E-17 和 E-18，每次详情都显示了相应 ID，可访问性树中的 dialog 名称为 Shift notes。点击 Done 后两次仍处于打开状态，按 Escape 后两次关闭。Attention 文本的计算颜色为 rgb(119, 51, 51)，锁定 token 定义为 #8a3900。该实测确认样页的三个预置问题及两个阴性对照，覆盖的是这一浏览器和样页。读屏器播报、缩放与原生设备交互均未在此走查。
