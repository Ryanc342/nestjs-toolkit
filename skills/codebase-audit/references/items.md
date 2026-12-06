# Audit methods

Each ID is stable. Give the scope and evidence for a clear result. Metrics prioritize reading. Cite the concrete consequence before reporting a defect. Sampling can support a local conclusion only. Keep a running ledger while inspecting the code.

## Hygiene

| Item | Method and decision evidence |
| --- | --- |
| Q01 Size | Rank owned files and functions against this codebase. Name the metric (physical lines, logical lines or statements), median, top outliers and specific symbol. Keep generated output out of the distribution. |
| Q02 Branching | Compare nesting and decision counts among similar functions, including TSX conditional paths. Cite the metric and a real hard-to-follow or untested path. Keep physical line counts distinct from complexity. |
| Q03 Responsibilities | Read large or complex candidates end to end. Identify independent reasons to change, e.g. one Nest controller owns persistence, notifications and transport, or one React component coordinates unrelated flows. Show both callers/responsibilities. |
| Q04 Dead/incomplete code | Check entry points, callers, tests, exports and runtime conventions. Confirm Nest decorators/DI tokens, Next route exports, framework filenames, project scripts and lazy imports before declaring a symbol unused. Trace an apparent TODO, success stub, fallback fixture or swallowed error to a reachable result. |
| Q05 Naming | At the declaration and caller show two credible interpretations with different effect, or multiple names for the same domain concept. Common abbreviations, generic types and conventional loop indices need no finding. |

## Change history

Use the repository's actual history window, typically the last year. Exclude generated, bulk-vendor and upstream-template history based on evidence. In shallow or single-commit repositories describe the actual coverage.

| Item | Method and decision evidence |
| --- | --- |
| Q06 Relative churn | Rank (added + deleted) / current lines among current files with at least the project median touches and changed lines. Include denominator, medians, window and candidate commits. |
| Q07 Hotspots | Among files above the median in both size and number of changes, rank by touches × lines. Record values, inspect the leading paths and separate risk ranking from defects. |
| Q08 Fix rework and reverts | From candidate fix-subjects and explicit revert commits, inspect both patches on the same behavior. File overlap or a commit subject alone is insufficient. On the first audit, check available reverts and mark the previous-report-dependent part unverified. |
| Q09 Short-term rewrite | Since the previous applicable report date, count deleted lines in previously touched paths divided by all deleted lines. This file-level proxy cannot tell whether the exact same lines were rewritten. Report it as descriptive only. First audit, empty denominator or insufficient history leaves the measure unavailable. |

## Architecture

| Item | Method and decision evidence |
| --- | --- |
| Q10 Tangles and propagation | Take the scoped graph, quantify the largest mutually dependent runtime group and average share of other files reached. Distinguish types, runtime imports and unresolved/dynamic registrations. Illustrate a change with its transitive consumers. |
| Q11 Hidden links | Rank pairs that frequently co-change. Exclude broad bulk commits and direct imports. Read paired commits for an implicit business, string event, cache or schema dependency. Report both files and a shared requirement. |
| Q12 Layer skips / unstable dependencies | Starting at a high-fan-in changing file, trace a real chain. Look for server-only data entering a client bundle, route or service bypassing its public owner, or database access across Nest modules. Cite the project boundary and actual edge. |
| Q13 Coupling | Rank in-degree and out-degree separately, preserving isolated files and exclusions. Explain why a connection impedes a change with a concrete example. A facade, framework entry or composition root can legitimately have many edges. |
| Q14 Responsibilities at boundaries | Compare a controller/provider or route/page with peers and its children. Look for redundant React state and effects, oversized client boundaries, unchecked DTOs, or data shaping duplicated in UI. Trace lifecycle and actual re-render, stale result or exposure. Use a profile/trace for performance claims. |
| Q15 Cycles | Reuse configured ARC-04 evidence if available. Provide an edge-by-edge runtime return path. Type-only links are coupling evidence. Inspect Nest provider registration and injection separately before concluding runtime failure. |
| Q16 Drift | Compare observed edges and layer roles with a specific ADR, public interface or project policy. Reuse existing ARC-03 or API boundary results. Record relevant unchecked dynamic edges. With no documented rule, distinguish an uncovered convention from a violation. |

## Duplication

| Item | Method and decision evidence |
| --- | --- |
| Q17 Duplicate authority | Find independent definitions of a threshold, status, validation or DTO across Nest services, jobs, React forms and schemas. Identify the same operation and compare outputs on a concrete boundary input. Generated clients and deliberate UI hints can mirror a contract. Cite all locations and give one finding even if BUS/API also applies. |
| Q18 Competing implementations | Trace two implementations of the same feature e.g. a route handler versus a Nest endpoint or local shadcn wrapper versus a hand-copy. Confirm the shared user promise, differing behavior, and project preset/token or component provenance. Visual similarity and clone percentages are leads. |

## Tests

| Item | Method and decision evidence |
| --- | --- |
| Q19 Behavioral assertions | Connect a test input to its business result and adverse path. Flag empty assertions, snapshots masking behavior, or mocks returning exactly the value asserted when the actual owner can fail without failing the test. A smoke/status-only test can be intentional. |
| Q20 UI selectors | Inspect a real DOM/test pair. Prefer role, accessible name or stable user-facing semantics where available. Confirm which harmless markup reorder would invalidate an index, class or selector. Project test IDs can be appropriate when no stable semantic selector exists. |
| Q21 Flakiness | Rerun one existing failing or suspicious test under the same dependencies and isolated fixtures, optionally shuffled with a supported seed. Cite test name, commands/seeds, both outcomes and environmental differences. A deterministic failure or missing service is not a flaky result. |
| Q22 Implementation coupling | Identify the observable behavior preserved by an internal refactor but rejected by an interaction mock, component tree snapshot or assertion of call order. Keep integration protocols and intentionally specified side-effect ordering distinct. |

## Longevity

| Item | Method and decision evidence |
| --- | --- |
| Q23 Within-major lag | Compare direct declared ranges and locked/installed versions with dated registry information for the latest compatible stable release. Distinguish production and development chains. Preserve peer/engine constraints. Offline registry state leaves freshness unverified. |
| Q24 Major-version/support lag | Compare deployed runtime and framework major versions with dated maintainer release/support policies. Separate a supported pinned major and an unsupported runtime. Record active compatibility constraints. |
| Q25 Unused dependencies | Search imports, package scripts, plugins, CLI bins, config, tests, workspace peers and framework discovery. Identify the package owner and permitted uses. Tree-shaken code and tool-only dependencies need usage evidence. |
| Q26 Upgrade regressions | Compare lockfile and manifest changes with later fixes. Demonstrate the same failing contract or behavior using patches/test history. Temporal proximity is a lead. First run can inspect available upgrades and identify missing previous-report coverage. |
| Q27 Maintenance | Confirm a dated deprecation, archive or explicit maintainer notice for the exact package and identify its direct/transitive path. Inactivity alone is a lead. A lookup failure leaves current maintenance status unverified. |
| Q28 Review priority | Intersect complexity, change frequency and lines changed per commit. Read externally reachable or data-owning paths first. Cross-reference an independent confirmed Q30 finding where present. Ranking alone is no security finding. |
| Q29 Co-location | After deduplication intersect the current run's Q01–Q05 paths with Q30 evidence. Name both IDs and explain the weak correlation, for prioritization only. Avoid implying one caused the other. |
| Q30 Defensive security controls | Inspect declared application entry points and local configuration. Use the ten control groups below. Cite route, guard, data owner or dependency, environment, and current advisory/evidence date. Avoid exposure of secret values. |
| Q31 Schema change impact | Locate actual migrations and related consumers. Inspect commits that change a migration and application code. Count other paths and changed lines, then trace migration, persistence owner, API and client in one representative change. |
| Q32 Validation vs storage | Compare actual DTO pipes/schema parsers with ORM model and effective migrations for nullability, uniqueness, range and relationships. Trace retries/concurrent writes to storage guarantees, transactional boundaries or compensation. UI validation alone gives no server evidence. |
| Q33 Query amplification | Trace iteration/list rendering into a database operation. Compare query counts for two fixture sizes using existing isolated instrumentation or tests. Cite static per-row access as a lead when no query count is available. |
| Q34 Effective schema | Reconstruct the final schema after alters/drops. Verify relationships, foreign keys, polymorphic ownership and enum/value-list consistency against actual writes. Document deliberately external references. Inspect committed schema/migrations or an authorized test database. |

### Q30 coverage detail

Record observed, unavailable or inapplicable evidence for each relevant group of the OWASP Top 10:2025 inventory. Inspect defensive controls and existing ordinary authorization/rejection tests. Keep all ten accounted for. No live probing is required.

- A01 access control. Trace server-side guard, ownership/tenant scoping and protected operations. Include egress restrictions for user-specified destinations when applicable.
- A02 security configuration. Inspect intended deployment defaults, headers, framework policy and client/server configuration boundaries.
- A03 software supply chain. Read locked dependency chains, existing advisories with dates and build inputs.
- A04 cryptography. Identify sensitive data handling, transport policies and established mechanisms via source/configuration declarations.
- A05 injection. Review data-to-query/render boundaries for parameterization, output handling and trusted types.
- A06 design. Trace privilege transitions, concurrent updates, resource ownership and invariants with current governance evidence.
- A07 authentication. Trace session/token lifecycle and configured identity checks across entry points.
- A08 software/data integrity. Inspect trusted artifact sources, incoming message authenticity and replay controls.
- A09 logging/alerting. Trace exceptional and authorization events to useful, redacted evidence.
- A10 exceptional conditions. Trace an expected error through service, exception filter, server response and UI. A swallowed failure or success-shaped fallback requires a concrete reachable path.
