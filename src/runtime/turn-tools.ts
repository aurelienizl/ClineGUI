import type { AgentTool, ToolExecutors } from '@cline/sdk'
import { codingStyleTool } from './coding-style'
import { expansionHook } from './expansion'
import { type Jobs, outputHooks, taskTools } from './jobs'
import { memoryHooks, notebookTools } from './notebook'
import { sleepTool } from './sleep'
import { type TaskStore } from './task-store'
import type { turnConfig } from './turn-config'
import { delegationTool, type Delegation } from './delegation'
import type { Notes } from '../shared/task'

type TurnTools = ReturnType<typeof turnConfig> &
  Delegation & {
    store: TaskStore
    notes: Notes
    notify: (value: Notes) => void
    jobs: Jobs
    mask: (text: string) => string
    mcpTools: AgentTool[]
    toolExecutors: Partial<ToolExecutors>
  }

// Each child has its own SDK execution and progress channel. Keep services,
// workspace, policies and cancellation tied to the originating turn.
export function turnTools({
  config,
  toolPolicies,
  store,
  notes,
  notify,
  jobs,
  mask,
  mcpTools,
  toolExecutors,
  ...delegation
}: TurnTools) {
  const act = config.mode === 'act'
  const hooks = {
    ...outputHooks(store, mask),
    ...expansionHook(
      store,
      mcpTools.map((t) => t.name),
    ),
  }
  const shared = [codingStyleTool(store.folder), sleepTool, ...taskTools(store, jobs, act), ...mcpTools]
  const extraTools: AgentTool[] = [...shared, ...notebookTools(store, notes, act, notify)]
  extraTools.push(
    delegationTool({ ...delegation, config, toolPolicies, store, shared, toolExecutors, hooks }),
  )
  return { hooks: act ? memoryHooks(hooks) : hooks, extraTools }
}
