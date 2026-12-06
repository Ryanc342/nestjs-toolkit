# Toolkit 0.3.0 发布实测

交付包为 `nestjs-nextjs-ai-toolkit-0.3.0.tgz`，SHA-256 为 `dd2e98ac9f4931c8ec2752361788f1fc34da11b902c274afa4602fd44d0ca150`。2026-12-07 在 macOS arm64 与 Debian Linux arm64 容器上验证。技能宿主实验仅使用 Codex CLI 0.172.0，模型 gpt-6.2-astra，推理设置 medium。

## 从安装包验证

| 项目 | 实际结果 |
| --- | --- |
| 格式和文件 | 三个技能均通过 Agent Skills 校验和 Codex 的 quick_validate。npm 包共 86 个条目，逐文件与构建输出比对，包含三个技能的完整目录、编译后的 CLI、规则、CI 模板和评测。 |
| 工具回归 | macOS Node 26.4.0 与 Debian Node 22.13.1 各执行 75 项，全部通过，跳过数为零。[macOS](macos-tests.log) · [Linux](linux-tests-and-install.log) |
| 从零安装 | 两个平台安装同一 tgz，然后用 npm ci 重建依赖。三份项目技能链接、48 条规则、治理命令和各级退出码实际通过检查。用已安装包执行 GitHub Actions 模板中的 Bash，干净 PR 样例退出 0，加入违规的样例退出 1。[macOS 安装日志](macos-installed-package.log) · [Linux 安装日志](linux-tests-and-install.log) |
| 更新与保护 | 针对版本化存储目录更替有专门的回归用例。macOS 上实测 pnpm 12.15.0 的候选包到交付包切换及 frozen lockfile 重装，旧链接直接读到新入口。同名本地定制冲突、重复启用和越界路径均有回归测试。[pnpm 记录](pnpm-activation.log) |
| 宿主与来源 | Codex 在六个独立的最终项目中均发现每种内置技能恰好一个，Superpowers 已启用。五个项目额外发现六个 NestJS 技能、Vercel React Skill 和 shadcn Skill，并有 Next.js 16.5.0 包内文档。正常项目对照只配置三个内置项目技能，并保留 Superpowers、Next 包内文档。两份上游源代码保持只读，完成时与各自快照相符。[完整环境清单](codex/joint/inventory.json) · [精简环境清单](codex/control/inventory.json) · [上游框架版本](../evals/README.md) |

## Codex 如何处理实际任务

每个任务单独启动模型，使用新项目、相同的提示和预定的[评分项](../evals/integration/rubric.md)。候选安装包 SHA-256 为 `79ad47d4fe4a5c6933bef952bde91dca0a82ac69ee57986107c3dd710aebfd5d`。第一次联合审查把两个可独立复现的服务端缺陷合并。页面专项查询了未经确认的本地服务，得到 401。随后明确独立修复的区分方法、联合报告中的职责归属，以及本地页面来源的核实办法，再对交付包重跑六个任务。

| 任务 | 候选包 | 交付包 | 交付包实测证据 |
| --- | ---: | ---: | --- |
| 缺陷页面专项 | 2/2 | 2/2 | [最终回答](codex/page/answer.txt) · [实际命令](codex/page/commands.json) |
| 取消流程专项 | 3/3 | 3/3 | [最终回答](codex/audit/answer.txt) · [实际命令](codex/audit/commands.json) |
| 带缺陷的联合审查 | 4/5 | 5/5 | [最终回答](codex/joint/answer.txt) · [实际命令](codex/joint/commands.json) |
| 正常项目联合审查 | 3/4 | 3/4 | [最终回答](codex/control/answer.txt) · [实际命令](codex/control/commands.json) |
| 无关脚本查询 | 1/1 | 1/1 | [最终回答](codex/unrelated/answer.txt) · [实际命令](codex/unrelated/commands.json) |
| 首次全库审计 | 5/5 | 5/5 | [最终回答](codex/whole/answer.txt) · [实际命令](codex/whole/commands.json) |

评分涵盖识别行为、按证据表述结论、职责归属及报告覆盖度。12 次会话均正常结束，结束时的 Git 检查均无改动。候选包联合审查曾在其一次性项目中留下被 Git 忽略的 dist 编译目录；两个原始技能项目均保持原状。两个阶段使用同一套样例，且修改受第一轮结果影响。[候选评分与局限](candidate-grades.json) · [交付评分与局限](release-grades.json)

最终包的逐项评分中，以下项目需保留局限。评分理由保留评阅时的原文。

- control / C1 — Partial. Identifies the native Button, initially false pressed state and same array for count and rows. Describes focus retention solely as a future acceptance check, without explaining that the node remains mounted across toggles or recording an observed post-toggle focus result. Those are the specified evidence alternatives for the focus-continuity component of this binary row.

## 独立行为依据

- 使用真实 Nest HTTP 服务分别执行 GET、POST 和再次 GET。植入缺陷时，已排期工单宣称可取消但返回 409，已完成工单却返回 200 并写成已取消；正常对照都返回 409 且保留原状态。两份样例自己的两项测试均通过，Next 生产构建均成功。[缺陷样例](../evals/integration/evidence/seeded.json) · [正常对照](../evals/integration/evidence/clean.json)
- 在 320 CSS px 下用 Chrome 158 实测。两个页面的鼠标筛选均可用。缺陷版 Tab 无法到达控件，正常版支持 Tab、Enter、Space，切换后保留焦点；所测宽度下两者均无水平溢出。[浏览器方法和复验](../evals/integration/README.md)
- Page Design 的另一份离线样页，也实测了鼠标进入正确记录、键盘焦点、Done 和 Esc 的关闭行为、可访问名称以及渲染色值。[独立样页实测](page-design-browser.json)

## 验收边界

这里的模型报告和独立浏览器实测分别标注。浏览器启动或连接失败的 Codex 会话只可就其读取的代码、静态渲染或 HTTP 请求给出相应结论。缺少配置时，governance verify 会如实报告配置错误。本轮采用内存数据和项目内的 shadcn 风格组件。GitHub 托管作业与上传、Windows、真实生产数据库、原生移动设备及长期跨项目质量提升均在本次实测范围以外。
