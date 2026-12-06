# governance CLI

从目标项目根目录运行本地安装的 `./node_modules/.bin/governance`，或用 `--root DIR` 指定项目。下文用 governance 代表这个可执行文件。所有业务命令支持 `--json` 或 `--format json`，适合保存证据或由 CI 读取。

| 命令 | 行为 |
| --- | --- |
| `skills [--agent agents｜claude｜all] [--write]` | 预览三个随包提供的技能。加 --write 创建相对链接：agents 对应 .agents/skills（Codex），claude 对应 .claude/skills（Claude Code），默认 all 两处都建。任一目录有同名文件或目录冲突，会列明位置、两处都不写入并退出 2。 |
| `detect` | 输出项目事实、证据路径及可选检查。版本来自清单声明。多个冲突来源会标为 AMBIGUOUS，缺乏依据时为 UNKNOWN。 |
| `init --dry-run` | 预览 governance.config.yaml。单独运行 init 也只预览。 |
| `init --write` | 排他创建配置。已有配置会报错退出。 |
| `doctor` | 检查配置、命令、工作目录以及声明的输入路径。存在 governance.dependencies.yaml 时，还检查每个 required 为 true 的技能是否同时位于 .agents/skills 与 .claude/skills：缺失为 UNVERIFIED（退出 3），条件值为 N/A，清单格式错误为 ERROR（退出 2），没有清单则跳过。init 预览在清单不存在时附带清单模板。 |
| `check` | 执行配置的架构、契约检查及 quick 项目命令。 |
| `impact [--base REF]` | 使用 Git 比较新旧图，列出改动文件及其传递消费者。 |
| `verify [--base REF] [--save]` | 执行全部已配置的自动检查。save 另将报告写到 .governance/reports/last.json。 |
| `verify --fresh` | 检查上次保存的报告、版本与输入，匹配时返回原检查状态。 |
| `baseline [show｜create｜shrink]` | 显示、显式建立或收缩历史架构例外。baseline 默认只显示。 |

## 为已有项目配置检查

配置版本为整数 1。路径相对项目根目录，使用正斜杠。架构边界的 from 和 forbid 都是完整的目录前缀或文件路径。显式边界的起点也会参与扫描，包括 roots 以外的起点。下例适合随源码附带的工单项目。

```yaml
version: 1
architecture:
  roots: [api, contracts, integrations, web]
  cycles: true
  boundaries:
    - from: web
      forbid: api
checks:
  - id: compile
    cwd: .
    command: [npm, run, compile]
    phase: quick
  - id: test
    cwd: .
    command: [npm, run, test]
    phase: full
  - id: build-web
    cwd: .
    command: [npm, run, "build:web"]
    phase: full
```

自动识别以项目实际清单、工作区、锁文件和源文件为据。查看预览后可补充本项目的 lint、架构检查、契约、integration、E2E 或构建脚本。每个已列命令均为必需。多应用可以有不同 cwd。没有包管理器证据时，先根据项目事实补齐命令。项目脚本由可信维护者配置，会以当前用户身份运行；每个命令使用参数数组，输出保留末段。默认每项命令最多 300 秒，可用 `--timeout SEC` 调整。

如果项目通过共享 TypeScript 契约联通两端，可以继续使用类型检查与 HTTP 测试。已有 OpenAPI 流程可按项目真实路径配置以下任一项或两项。基线和当前文档需要是不同的文件。

```yaml
contracts:
  baseSchema: contracts/released.yaml
  schema: contracts/openapi.yaml
  generatedFiles: [contracts/generated/client.ts]
  generator:
    cwd: .
    command: [node, tools/generate-client.mjs]
    inputs: [tools/generate-client.mjs, contracts/openapi.yaml]
```

例中生成脚本必须能仅凭所列输入和执行环境中的工具产出目标文件。需要依赖安装、复杂组合 schema 或完整 OpenAPI 差异规则的项目，可通过 checks 注册项目已维护的生成一致性检查或 oasdiff 命令。[规则覆盖说明](COVERAGE.md)

## 影响、基线与可信比较

impact 默认比较当前 HEAD 及工作区；指定分支时从其与 HEAD 的共同祖先比较。纳入已暂存、未暂存、未跟踪的改动和重命名的两端。返回的 consumers 是变化文件之外的传递消费者，范围限于可解析的本地导入和再导出。它会读取基准版本的相关源码来追踪删除或移动前的边。遇到无法解析的路径、非字面量引用或基准读取限制会报告缺口。事件名、依赖注入和仓外客户端仍需审查。

baseline create 只接受当次完整架构扫描已发现的 ARC-03 和 ARC-04。例外键由规则、源文件和目标组成。重复 create 会报错；shrink 只保留仍然存在的旧键。它不会补录新发现，也不会忽略脚本失败或契约破坏。将 .governance/baseline.json 与项目配置纳入代码审查。写入期间会加互斥锁，异常终止遗留锁时应确认写进程已经退出再清理。

在 PR 使用 `verify --base <可信目标提交>`。相对基准新增的历史例外、移除或更换检查命令、修改对应 package scripts、去掉边界或缩减扫描范围、改变已认可的契约比较基线等，会产生 POLICY-REVIEW 发现。源码中的新增整文件检查抑制也会报告。发现表示该变更需要审阅，其中可能包括合理的配置更新。合并例外应由仓库的可信流程处理。CLI 对配置和脚本的比较有明确范围，无法证明任意业务脚本或 CI 自身未被绕过。

## 报告与退出状态

| 退出码 | 含义 |
| ---: | --- |
| 0 | 当前命令声明的自动检查通过，或只读操作成功 |
| 1 | 出现新违规、待审策略变更或项目检查失败 |
| 2 | 配置、工具执行、超时或环境错误 |
| 3 | 必需证据缺失、扫描不完整或保存的报告失效 |

报告包含每一项的 PASS、FAIL、ERROR、UNVERIFIED 或 N/A、当前发现、已接受的历史记录、命令或检查依据。多种情况并存时按 ERROR、FAIL、UNVERIFIED 的优先次序选择退出码，其他结果仍保留。未配置的契约比较会列为 N/A。verify 没有项目命令时返回 3。语义审查另列 UNVERIFIED，由交付者附上实测或有出处的审查结论。

verify --save 把内容摘要、Git HEAD、工具和 Node 版本与报告绑定。Git 项目会检查索引、跟踪文件、未忽略的新文件及明确配置的输入；无 Git 时使用目录内容摘要。两次摘要之间若输入变化，验证报告将标明缺口。配置、基线、声明的源码或生成输入发生变化后，verify --fresh 也会拒绝使用旧证据。报告目录自身不纳入摘要。手动重定向时应写到项目外或 .governance/reports/，避免报告成为自己的输入。

指纹用于本地过期检测。依赖服务状态、环境变量、外部二进制、未声明的忽略文件和凭据并非可重现输入。CI 应从锁文件安装并重新执行 verify。Git 是 impact 与 --base 的前提，其他命令能在普通目录中运行。当前发布验证覆盖 macOS 和 Linux，Windows 原生命令启动行为待实测。
