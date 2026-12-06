# 在 GitHub Actions 中验证项目

[工作流模板](../templates/governance-ci.yml)面向使用 npm 和 GitHub.com 的项目。它在 PR 和 push 时安装锁定的依赖，执行完整的 `governance verify`，并将 JSON 报告附在该次 Actions 运行上。模板使用 GitHub 托管的 Ubuntu 24.04 和 Node.js 22.x。若项目约定了其他 Node.js 版本，可调整 `node-version`，并满足工具包的最低要求 22.13.0。

## 首次接入

将交付的 npm 压缩包放入项目的 `vendor/` 目录，然后在项目根目录执行以下命令。工作流直接调用本地安装的程序。CI 只需从项目检出压缩包，其他 npm 依赖仍按项目的锁文件安装。

```bash
npm install --save-dev ./vendor/nestjs-nextjs-ai-toolkit-0.3.0.tgz
mkdir -p .github/workflows
cp -i node_modules/nestjs-nextjs-ai-toolkit/templates/governance-ci.yml .github/workflows/governance-ci.yml
./node_modules/.bin/governance init --dry-run
```

若已存在同名工作流，将模板内容合并到现有文件。首次配置时，核对预览中的源码目录、边界和命令，再执行 `./node_modules/.bin/governance init --write`。已有 `governance.config.yaml` 的项目直接审查现有配置。将压缩包、`package.json`、`package-lock.json`、配置和工作流一起纳入版本控制。有历史例外时也提交经过审批的 `.governance/baseline.json`。

```bash
npm ci --include=dev
./node_modules/.bin/governance doctor
./node_modules/.bin/governance verify --json
```

## 比较范围与证据

| 触发方式 | 验证对象 |
| --- | --- |
| Pull request | 检出 GitHub 提供的 PR 合并结果，保留完整历史，并将事件中目标分支的提交 `github.event.pull_request.base.sha` 作为 `--base`。工具据此比较已审查的配置和基线。缺少基准时作业失败。 |
| Push | 对检出的提交运行 `verify --json`，覆盖已配置的静态检查和项目命令。报告的 `base` 为空。 |

GitHub 的 PR 事件决定默认检出的提交。[GitHub PR 事件说明](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request)

`Governance verification` 保留 CLI 退出码。0 表示本次执行范围通过，1 表示发现失败，2 表示配置或执行错误，3 表示证据不足。先在 Actions 运行的 Artifacts 中下载 `governance-<run-id>-<run-attempt>`，然后按 `results` 中的检查 ID、命令、目录、输出和限制定位问题。若安装或验证中断且没有生成报告，后续步骤会写入 `UNVERIFIED` 占位结果，具体原因见作业日志。文件位于 `RUNNER_TEMP`，生成报告本身不会改变项目指纹。Runner 进程终止时，产物可用性取决于上传步骤能否执行。

## 合并权限与验证范围

CI 会执行依赖安装的生命周期脚本及仓库配置的检查程序。模板给仓库令牌分配 `contents: read`，检出后解除 Git 凭据持久化。PR、工作流、压缩包、锁文件、npm 脚本或配置的作者仍能改变被执行的代码。配置与可信基准的比较能报告已覆盖的策略变更。合并权限由仓库管理员的保护规则决定。

需要将该结果作为合并条件时，在目标分支设置必需状态检查 `Governance verification`，并为工作流、工具包、锁文件、检查脚本、基线与配置指定有权限的审查人。需要独立于 PR 实现的强制验证时，由受信任的仓库或组织规则维护执行入口。业务语义、人工例外和未配置的检查仍需分别审查。[GitHub 受保护分支](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)

模板将三个官方 Action 固定到对应发布版本的提交。更新时核对发布记录及提交。[checkout v6.0.2](https://github.com/actions/checkout/releases/tag/v6.0.2) · [setup-node v6.3.0](https://github.com/actions/setup-node/releases/tag/v6.3.0) · [upload-artifact v6.0.0](https://github.com/actions/upload-artifact/releases/tag/v6.0.0)

## 已验证范围

在工具包源码目录运行 `node --test tests/ci-template.test.mjs`。测试读取交付的 YAML，在临时项目中执行其中的 Bash，以替身命令记录实参和模拟退出码。macOS arm64 的五项测试覆盖 push、PR、退出码 0/1/3、缺少 PR 基准、只读权限和失败后的证据路径。Linux arm64 容器另行执行了同一模板中的 Bash，验证 push 成功、PR 失败及缺报告回退。GitHub 托管 runner 的实际作业调度、checkout 和 artifact 服务上传仍待接入的仓库验证。
