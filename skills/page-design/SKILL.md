---
name: page-design
description: Use when designing, extending, reviewing or repairing the user experience of a web, mobile, tablet or desktop interface. Covers layout, component composition, navigation, interaction states and accessibility, including Next.js/React with shadcn/ui. 适用于页面设计、改版、交互走查和修复。
metadata:
  version: "0.1.0"
---

# Page Design

先用一句话说清谁在什么页面上完成什么动作，怎样看出结果。例如「调度员需要在同名工单中选对一条，并在登记失败后保留备注」。据此选择页面的组织、状态反馈和验收路径。用用户的工作语言交付。

**确认交付范围。** 给设计建议时说明适用前提；评审时只读；修复时针对可定位的成因并回归邻近状态；要求实现时按项目惯例完成可运行的改动。局部调整查一个同类页面往往已经足够。有明确冲突时列出两个要求、来源及需要取舍的具体行为，其他可独立推进的部分继续。

**找到既有约束。** 从路由、同级页面、实际导入的组件、主题入口与项目说明确认已用的组件、可调整项、明确锁定项。检查角色、字段、错误与状态转换的既有来源。使用 shadcn/ui 并不自动锁定全部主题。明确锁定的预设、组件或语义 token 应一路追踪到最终样式。Next.js/React 项目优先沿用实际启用的 shadcn 预设、组件和 Design Tokens。缺少设计系统时使用最近的页面惯例。原生、混合或跨平台产品保留既有 UI 栈，按目标平台单独判断。

| 当前决定 | 读取 |
| --- | --- |
| 布局落在哪个路由、如何保留草稿、怎样沿用 shadcn 和 Nest 约定 | [项目与组件落点](references/stack.md) |
| 视觉层级、字体、图片、密度、对比度和数据图表 | [视觉与信息呈现](references/visual.md) |
| 选表格或卡片、筛选和批量操作、表单、编辑器、对话或营销页面 | [按任务选择交互模式](references/patterns.md) |
| Web、iOS/iPadOS、Android、macOS、Windows 或 Linux 上的导航、窗口、输入和辅助功能 | [平台与设备情境](references/clients.md) |
| 审查截图、源码或运行页面，复现和复验 | [检查与证据](references/evidence.md) |

确认目标后比较实际可用的方案。对于重要取舍，说明哪项任务或约束决定了选择，并给一个能推翻该选择的观察。保留用户身份、选中记录、草稿和返回路径等已有行为。新的权限、端点或业务状态要先从项目确认。用真实存在的文案与数据范围说明界面。[设计交付单](assets/design-brief.md)与[页面审查记录](assets/interface-review.md)可按需摘用。

**接入已有协作。** Superpowers 已在主持需求、计划或复验时，把页面决定和验收观察记入同一任务。Next.js、React 和 shadcn 的官方 Skills 或匹配版本文档负责 API 与实现细节。跨越 Nest 权限、状态转换、响应契约或影响其他消费者的事项交由 Fullstack Governance 处理。Codebase Audit 汇总仓库级质量和重复代码发现。若审查包含上述事项，引用已有发现和证据一次，只补页面侧新观察。专门的页面 Skill、设计工具或浏览器插件均为可选；本目录中的资料可离线使用。

**交付观察。** 精确说明路径、对象/状态、环境和实际结果。连接本地服务前，先从本次启动记录或可核实的项目进程确认工作目录、端口与路由。缺少依据时可在独立端口启动此项目，或以源码结论交付并标明浏览器实测缺口。一张静态图可支持该状态的视觉结论。键盘操作、服务端结果、视觉焦点和屏幕阅读器播报分别需要相应证据。保留未执行的检查及最小验证方式。
