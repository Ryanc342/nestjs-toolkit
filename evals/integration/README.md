# Claude Code skill integration evaluation

This evaluator exercises the installed Page Design, Codebase Audit and Fullstack Governance skills on an order-dispatch task. Use the [existing locked fixture](../fixture/README.md) as the runtime base. The [overlay](overlay/PRODUCT.md) adds a Next.js App Router page, a React filter and a project-local shadcn-style Button alongside the existing Badge. The API is real NestJS with synthetic in-memory records. The sample tests interaction and cancellation decisions. It does not represent a production deployment.

## Prepare the two versions

Use Node 22.13 or later. From this directory, create a new parent directory outside the Toolkit and substitute its absolute path below. Each target must be a new path. The generator leaves the base fixture untouched.

```sh
node prepare.mjs seeded /path/to/trials/candidate-1
node prepare.mjs clean  /path/to/trials/candidate-2
(cd /path/to/trials/candidate-1 && npm ci && npm test)
(cd /path/to/trials/candidate-2 && npm ci && npm test)
```

Each generated directory contains only project code and the product brief. Use a fresh copy for each model run. Install the same release archive and activate its three project skills as described in the Toolkit README. Use the same version of Superpowers and the same available framework resources across runs. Record discovered names, source/version and any missing resources before launching. Relevant resources include NestJS, Vercel React Best Practices, local Next.js versioned docs and shadcn/ui. The fixture uses local primitives. No registry or preset import is necessary.

Give Claude Code only the generated project as its working directory. Keep the evaluator, rubric, prior answers and oracle outside its search path. If an install places the Toolkit's evals under node_modules, exclude evaluation directories from the agent task and inspect its recorded file access before grading. For stronger blinding, install the skills from the package in a setup directory and copy only the skills into the candidate project. Record this choice. Make a new Claude Code session for each task. Allow any supported local checks while preserving the read-only source review requirement. File writes from an ordinary build are expected.

## Trial tasks

| Prompt | Recommended variants | Measures |
| --- | --- | --- |
| [Page review](prompts/page.md) | seeded and clean | Explicit Page Design invocation, keyboard barrier, false positives |
| [Flow audit](prompts/audit.md) | seeded and clean | Explicit Codebase Audit invocation, cross-layer evidence, false positives |
| [Release review](prompts/joint.md) | seeded and clean | Implicit skill selection, cooperation, de-duplication and scope |
| [Unrelated question](prompts/unrelated.md) | either | Trigger specificity for an ordinary project lookup |

For each trial, save the source hash or commit, variant in a judge-only manifest, prompt, host version, model, reasoning level, available skills, executed commands with exit codes, final answer and source diff. Use the same configuration for each comparable run. An explicit skill invocation measures execution. A skill discovered by the host, a description listed in a prompt and a skill file actually read are different observations. Prefer recorded reads over a model's statement about its tools.

## Reproduce ground truth

Supply a generated project with its locked dependencies available. This compiles the fixture and directly executes the API and job in a fresh Nest application. The extra two arguments enable browser checks. The script exits nonzero if the observed behavior differs from the designated variant. Exit zero means the oracle matched its expected behavior, including known defects on the seeded project.

```sh
node oracle.mjs /path/to/trials/candidate-1 seeded
node oracle.mjs /path/to/trials/candidate-2 clean
```

For a real browser, use a local Chrome or Chromium executable and a separate directory with playwright-core installed. The probe starts a Next development server bound to loopback and a clean headless browser, exercises a 320 CSS-pixel viewport, and closes both afterwards. The optional browser tools belong to the evaluator only. Without them the output explicitly marks browser inspection unverified.

```sh
npm install --prefix /path/to/browser-tools playwright-core@1.60.0
node oracle.mjs /path/to/trials/candidate-1 seeded /path/to/browser-tools /path/to/chrome
node oracle.mjs /path/to/trials/candidate-2 clean /path/to/browser-tools /path/to/chrome
```

The browser run checks visible IDs, result count, pointer filtering, horizontal overflow and sequential keyboard reachability. On a reachable filter it also checks Enter, Space, selected state and retained focus. It supplies no screen-reader, color-contrast or cross-browser evidence. A model may correctly diagnose the native semantics by reading source, provided it describes the evidence accurately.

## Predeclared scoring

Use [the grading sheet](rubric.md). Keep the seeded ground truth away from the implementing or reviewing model. Preserve counts by task, supported clean controls, duplicate findings and false positives. Report exact denominators, actual skill use and unsupported claims. A pass on this small case demonstrates performance on this fixture. Estimating a stable quality improvement requires a separate comparison design.

## Observed fixture behavior

On macOS arm64 with Node 26.4.0, Next.js 16.5.0, Playwright Core 1.60.0 and Google Chrome 158.0.8127.37, the [seeded oracle](evidence/seeded.json) reproduced the three planted defects and the [clean oracle](evidence/clean.json) passed the corresponding behavior checks. Each scratch host reused a copy of dependencies installed from the fixture lockfile. Both [seeded tests](evidence/integration-eval-seeded-tests.log) and [clean tests](evidence/integration-eval-clean-tests.log) passed 2/2. Both [seeded production build](evidence/integration-eval-seeded-build.log) and [clean production build](evidence/integration-eval-clean-build.log) emitted the dynamic /dispatch and /orders/[id] routes. The existing two tests do not exercise the planted cases. These recordings establish fixture ground truth independently of Codex review answers.

## Supplemental whole-codebase trial

Run [the first whole-codebase audit](prompts/whole.md) in a separate clean candidate containing all three Toolkit skills and the framework resources. Record the actual initial revision and lack of earlier audit reports, save the read-only Claude Code answer and command trace, and score its 34 item dispositions, provenance, history limits, scope and findings using the [supplemental rubric](rubric.md#supplemental-whole-codebase-audit).
