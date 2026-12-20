import {
  createBuiltinTools,
  createDelegatedAgentConfigProvider,
  createSpawnAgentTool,
  type AgentTool,
  type ToolExecutors,
  type ToolApprovalRequest,
  type ToolApprovalResult,
} from '@cline/sdk'
import { expansionHook } from './expansion'
import { type Jobs, outputHooks, taskTools } from './jobs'
import { notebookTools } from './notebook'
import { sleepTool } from './sleep'
import { type TaskStore, taskPrompt } from './task-store'
import type { turnConfig } from './turn-config'
import type { Notes } from '../shared/task'

type TurnTools = ReturnType<typeof turnConfig> & {
  store: TaskStore
  notes: Notes
  notify: (value: Notes) => void
  jobs: Jobs
  mcpTools: AgentTool[]
  toolExecutors: Partial<ToolExecutors>
  requestToolApproval: (request: ToolApprovalRequest, source?: string) => Promise<ToolApprovalResult>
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
  mcpTools,
  toolExecutors,
  requestToolApproval,
}: TurnTools) {
  const act = config.mode === 'act'
  const hooks = {
    ...outputHooks(store),
    ...expansionHook(
      store,
      mcpTools.map((t) => t.name),
    ),
  }
  const shared = [sleepTool, ...taskTools(store, jobs, act), ...mcpTools]
  const extraTools: AgentTool[] = [...shared, ...notebookTools(store, notes, act, notify)]
  const configProvider = createDelegatedAgentConfigProvider({ ...config, hooks })
  const spawn = createSpawnAgentTool({ configProvider })
  extraTools.push({
    ...spawn,
    async execute(input: unknown, context) {
      const { systemPrompt, task } = (input ?? {}) as { systemPrompt?: unknown; task?: unknown }
      if (typeof systemPrompt !== 'string' || typeof task !== 'string' || !task.trim())
        throw Error('Provide systemPrompt and task for the subagent.')
      const current = await store.notes()
      const tools = createBuiltinTools({
        cwd: store.folder,
        executors: toolExecutors,
        enableBash: act,
        enableApplyPatch: act,
        enableEditor: act,
        enableAskQuestion: false,
        enableSkills: false,
        enableSubmitAndExit: false,
      }).filter((tool) => toolPolicies[tool.name]?.enabled)
      const source = task.split('\n')[0]!.slice(0, 120)
      const child = createSpawnAgentTool({
        configProvider,
        toolPolicies,
        subAgentTools: [...tools, ...shared, ...notebookTools(store, current, act, notify)],
        requestToolApproval: (request) => requestToolApproval(request, source),
        onSubAgentEvent(event) {
          if (event.type === 'content_start' && event.contentType === 'tool')
            context.emitUpdate?.('Using ' + event.toolName + '\n')
        },
      })
      context.signal?.throwIfAborted()
      context.emitUpdate?.('Working on ' + source + '\n')
      const response = await child.execute(
        {
          task,
          systemPrompt:
            systemPrompt +
            '\nWork in ' +
            config.mode +
            ' mode. Return your conclusions and evidence to the parent.' +
            taskPrompt(current, true, act),
        },
        context,
      )
      return { ...response, task: source }
    },
  })
  return { hooks, extraTools }
}
