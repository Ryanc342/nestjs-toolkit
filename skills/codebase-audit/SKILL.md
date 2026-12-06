---
name: codebase-audit
description: Use when the user explicitly requests a whole-codebase quality audit, an explicitly scoped quality audit of an existing subsystem or flow, or a periodic repository health report for NestJS, Next.js, React or TypeScript. 适用于明确要求的全库或指定子系统质量审计、技术债盘点及 AI 编程通病检查。
---

# Codebase Audit

Produce a read-only assessment of the requested snapshot. A branch, feature or visual review on its own stays in its original workflow. A smaller audit explicitly requested with this skill can use the same methods. Label it with its actual scope.

1. Record the repository root, commit or snapshot, uncommitted changes, project instructions and requested scope. Read the [scope and evidence guide](references/evidence.md) for file ownership, previous reports, and running checks safely. Inventory the actual workspaces, stack, component source, scripts and test environments. Preserve the user's current branch and files.
2. Work through [the 34 audit items](references/items.md). Use each row's method and evidence. Include project-specific AI-generated regressions where they occur, such as duplicate rules, empty success paths, invalid type assertions and tests that assert their own mocks. Explain the observed behavior without guessing who wrote the code.
3. Reuse current existing checks with their scope, revision and outputs. The optional bundled [history](scripts/history.mjs) and [graph](scripts/graph.mjs) helpers provide measurements. Commands and manual alternatives are in the evidence guide. Missing tools or services leave an evidence gap for the affected items. Continue with the rest.
4. Return the [owner summary and technical ledger](references/report.md) in the user's language. For a whole-codebase audit, show one identifiable status for each of Q01 through Q34, even for first runs or empty areas. Keep leads distinct from verified findings. Report metrics separately from behavior. Deliver in chat by default. When a report file is requested, write to the requested location or the repository's report convention.

## Collaboration

Use the existing Superpowers workflow for planning, fixes and delivery. Perform this audit within a single agent when needed. Official framework skills or project-version docs resolve Nest, Next, React and shadcn API details. Page Design owns visual decisions and rendered interaction reviews. Fullstack Governance owns named ARC/BUS/API/INT constraints, baseline decisions and the verification CLI. In a joint review name the lead for each issue and credit the contributing skills once, including which interaction, diagnostic or governance evidence each supplied. On a clean review put those roles alongside the checks performed. Before merging two symptoms, test whether fixing one decision would also fix the other. Keep independently failing decisions separate, with their own regression checks. Map a finding to an applicable existing rule and cite the shared evidence once. Automatic checks, semantic review and the human-readable report have distinct coverage.

If only this skill is available, use the methods below with repository evidence. A whole-codebase audit can proceed offline. Historical, advisory, database or browser coverage depends on the specific evidence available.
