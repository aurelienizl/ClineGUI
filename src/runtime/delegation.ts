import { randomUUID } from 'node:crypto'
import {
  createBuiltinTools,
  createDelegatedAgentConfigProvider,
  createSpawnAgentTool,
  type AgentTool,
  type AgentHooks,
  type ToolExecutors,
  type ToolApprovalRequest,
  type ToolApprovalResult,
} from '@cline/sdk'
import { result, toolInput } from './activity'
import { notebookTools } from './notebook'
import { type TaskStore, taskPrompt } from './task-store'
import type { turnConfig } from './turn-config'
import type { AgentUpdate } from '../shared/agents'

export type Delegation = {
  controllers: Map<string, AbortController>
  emit: (event: AgentUpdate) => void
  preview: (text: string) => string
  requestToolApproval: (
    request: ToolApprovalRequest,
    source: string,
    signal: AbortSignal,
  ) => Promise<ToolApprovalResult>
}
type Options = Delegation &
  ReturnType<typeof turnConfig> & {
    store: TaskStore
    shared: AgentTool[]
    toolExecutors: Partial<ToolExecutors>
    hooks: AgentHooks
  }

// One controller per execution, independent of provider-assigned IDs, which
// can be reused across turns. Stopping a child still returns a report to Cline.
export function delegationTool({
  config,
  toolPolicies,
  store,
  shared,
  toolExecutors,
  hooks,
  controllers,
  emit,
  preview,
  requestToolApproval,
}: Options): AgentTool {
  const act = config.mode === 'act'
  const configProvider = createDelegatedAgentConfigProvider({ ...config, hooks })
  return {
    ...createSpawnAgentTool({ configProvider }),
    async execute(input: unknown, context) {
      const { systemPrompt, task } = (input ?? {}) as { systemPrompt?: unknown; task?: unknown }
      if (typeof systemPrompt !== 'string' || typeof task !== 'string' || !task.trim())
        throw Error('Provide systemPrompt and task for the subagent.')
      const id = context.toolCallId ?? ''
      const token = randomUUID()
      const local = new AbortController()
      const signal = context.signal ? AbortSignal.any([context.signal, local.signal]) : local.signal
      const source = task.split('\n')[0]!.slice(0, 120)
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
      }).filter((t) => toolPolicies[t.name]?.enabled)
      let pending = 0
      const child = createSpawnAgentTool({
        configProvider,
        toolPolicies,
        subAgentTools: [...tools, ...shared, ...notebookTools(store, current, false, () => {})],
        async requestToolApproval(request) {
          if (++pending === 1) emit({ kind: 'agent', event: 'approval', id, waiting: true })
          try {
            return await requestToolApproval(request, source, signal)
          } finally {
            if (--pending === 0 && !signal.aborted)
              emit({ kind: 'agent', event: 'approval', id, waiting: false })
          }
        },
        onSubAgentEvent(event) {
          if (signal.aborted) return
          if (event.type === 'content_start' && event.contentType === 'tool') {
            emit({
              kind: 'agent',
              id,
              event: 'step',
              step: {
                id: event.toolCallId ?? '',
                name: event.toolName ?? 'Tool',
                input: preview(toolInput(event.toolName, event.input)),
              },
            })
          } else if (event.type === 'content_end' && event.contentType === 'tool') {
            const stepResult = result(event.toolName, event.output, event.error)
            emit({
              kind: 'agent',
              id,
              event: 'end',
              stepId: event.toolCallId ?? '',
              output: preview(stepResult.text),
              failed: stepResult.role === 'error',
              durationMs: event.durationMs,
            })
          }
        },
      })
      signal.throwIfAborted()
      controllers.set(token, local)
      emit({ kind: 'agent', id, event: 'start', token, started: Date.now() })
      try {
        const response = await child.execute(
          {
            task,
            systemPrompt:
              systemPrompt +
              '\nWork in ' +
              config.mode +
              ' mode. Return your conclusions and evidence to the parent.' +
              taskPrompt(current, true, act, true),
          },
          { ...context, signal },
        )
        if (!local.signal.aborted) return { ...response, task: source }
      } catch (error) {
        if (!local.signal.aborted) throw error
      } finally {
        controllers.delete(token)
        local.abort()
      }
      return {
        task: source,
        text: 'Stopped by the user. Do not retry this assignment.',
        finishReason: 'aborted',
      }
    },
  }
}
