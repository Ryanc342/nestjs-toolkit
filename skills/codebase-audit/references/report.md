# Owner summary and audit ledger

Record the root or workspace names, full revision and working-tree state, evidence time, included applications, exclusions, review window/base, tool versions and exact executed commands with exit results. Describe samples (e.g. 7 of 14 handlers) and the gap left by missing environments. Put user-facing impact and what remains uncertain first in the user's language. Then provide detailed evidence a maintainer can recheck.

## Findings

One report-local ID such as Q17-1 per underlying issue. Include item ID(s), location(s) with file and line or symbol, observed evidence, concrete impact and confidence. Static facts can be verified by reading two code paths. Claims about runtime behavior must identify the actual entry, sample, expectation and observed output. If intent is unknown, distinguish a proven disagreement from which choice the product requires. Mark a candidate needing confirmation as a lead. Dates, age, churn, typecheck success and blanket coverage percentages alone establish no behavioral defect.

Merge the same underlying issue at overlapping locations, including cross-layer producer and consumer locations. Keep each distinct evidence source and cross-reference applicable ARC/BUS/API/INT IDs or existing command findings. For each proposed merge, identify the single correction that makes both observations pass. Two sites that reach different wrong decisions can share a rule and code owner while requiring separate fixes and distinct regression checks. Link related findings to the common rule. Audit findings report evidence. Fixes and their work plans belong to the subsequent task if requested.

## Item ledger

For all Q01–Q34 in a whole audit, give an identifiable item, result, evidence or reason, and any untested subpart. Adjacent IDs can share an evidence line if each ID and its distinct applicability remain visible.

| Result | When to use |
| --- | --- |
| FINDING | The evidence demonstrates the reported quality issue within the stated scope. Link the report-local ID. |
| CLEAR | The identified method was applied to the stated scope without a confirmed issue. Explain what was actually checked. |
| UNVERIFIED | The item or part of it lacks sufficient evidence. Record missing data, unavailable dependency or failed command. |
| N/A | A project fact shows the trigger cannot apply. Cite the inventory or implementation that supports this. |

For a partial item give both the observed fact/finding and the unverified part. Example: on a first audit Git may show an explicit revert (Q08) while a since-previous-report rewrite ratio (Q09) remains unavailable. An offline package registry cannot clear advisories. A missing database connection does not invalidate a conflict visible directly in the committed schema.

## Previous dismissals

If the project already keeps quality-check dismissals, read the item, file/symbol, reason, date and revision. Suppress an exact match only when the original reason still applies and the relevant committed and working-tree inputs (including related consumers/policy) remain unchanged. Recheck if a commit cannot be resolved, the file changed or moved, a consumer changed the meaning, or the snapshot is dirty in the relevant area. List counts and reasons. Existing Governance exceptions remain governed by that tool. A repository-level Qnn/“.” dismissal requires checking all relevant inputs. Audit execution never creates or accepts a dismissal on the user's behalf.

When saving a requested report, preserve any existing report of the same date by choosing an unused suffix (e.g. YYYY-MM-DD-2.md). The audit grants no implicit permission to modify application files, change branches, commit or merge. Use a final repository status comparison to distinguish pre-existing and new files.
