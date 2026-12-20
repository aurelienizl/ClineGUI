---
description: Delegate a change review and combine correctness and test coverage findings.
---

Review the changes identified by the user. If the scope is unclear, ask which files or change to review. Keep the review read-only.

1. Establish the affected files and expected behavior. In Plan, use the supplied changes or read the files directly.
2. Use two independent `spawn_agent` calls in one response. Give both the relevant paths, changes and constraints. Ask one to check correctness and compatibility, and the other to check test coverage and propose concrete regression tests. Ask both for evidence with file and line references. Neither should edit files.
3. Check the reports against the code, reconcile disagreement and remove duplicates. Report actionable findings in order of impact, plus any checks still needed. If a review could not run, say which part is missing.
