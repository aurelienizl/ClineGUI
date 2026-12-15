import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { checkPath, LinkedInstruction } from '../shared/instruction-path.ts'
import { builtins } from '../shared/servers.ts'
import type { Server } from '../shared/customization'

const examples = {
  'rules/engineering.md': `Follow the project's conventions and prefer focused changes. Check nearby code and tests before editing. Preserve unrelated work. For code changes, run the most relevant checks available and report what passed, what failed and anything you could not verify. Keep the final answer concise.
`,
  'skills/trace-code/SKILL.md': `---
description: Trace a feature from its entry point to its effects.
---

Start with the project map or search for the user-facing name. Follow one concrete input through the entry point, validation, core logic and output. Check the nearest tests for assumptions. Return a short call chain with file paths and symbols, then identify the best place to make the requested change. Mark any link you inferred.
`,
  'skills/debug-failure/SKILL.md': `---
description: Reproduce a failure and isolate its root cause.
---

Capture the expected behavior and the first unexpected result. Find the smallest reproducer using existing tests or a disposable fixture. Trace backwards from the failure and test one explanation at a time. When asked for a fix, add a regression check, confirm it catches the original failure, then make the smallest correction and rerun it. Report evidence for the cause and any remaining uncertainty.
`,
  'skills/test-design/SKILL.md': `---
description: Design focused tests for boundaries, failures and regressions.
---

Read a neighboring test and the public contract. Map representative inputs to observable outcomes, including a boundary and a failure. Compare against existing coverage and prioritize a missing case that would catch a realistic bug. When implementing, use the existing harness and deterministic fixtures. Run the focused suite and explain what regression each new assertion catches.
`,
  'workflows/review-changes.md': `---
description: Review local changes and report actionable findings.
---

1. Identify the requested review scope. By default use Git status to separate staged, unstaged and untracked paths. If no repository is available, review the files the user identified.
2. Inspect each relevant patch and read the surrounding implementation, callers and tests. Check new files separately. Track any truncated output.
3. Trace one normal case and one failure case through the changed behavior. Look for regressions, unintended side effects and missing coverage.
4. Return findings in order of impact with file and line, a concrete trigger, the consequence and a suggested fix. If none are supported by evidence, say so. List checks performed and any gaps. Leave edits for a follow-up request.
`,
}

// Existing files win, including after an interrupted first launch.
export async function installStarters(root: string, existing: Server[]) {
  for (const [file, text] of Object.entries(examples)) {
    const path = join(root, file)
    try {
      await checkPath(root, path)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, text, { flag: 'wx' })
    } catch (error) {
      if (error instanceof LinkedInstruction) continue
      if (
        !['EEXIST', 'ENOTDIR', 'EISDIR', 'EACCES', 'EPERM', 'EROFS'].includes(
          (error as NodeJS.ErrnoException).code ?? '',
        )
      )
        throw error
    }
  }
  const servers = [...existing]
  for (const name of Object.keys(builtins)) {
    const id = 'builtin-' + name
    if (servers.some((s) => s.id === id || (!s.workspace && s.name.toLowerCase() === name))) continue
    servers.push({
      id,
      name,
      target: name,
      enabled: true,
      type: 'builtin',
      args: [],
      cwd: '',
      values: [],
    })
  }
  return servers
}
