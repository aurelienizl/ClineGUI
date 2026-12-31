import { entryPrompt } from './prompt.ts'
import type { CoreSessionConfig } from '@cline/sdk'
import { validateAdvanced } from '../shared/advanced.ts'
import { modelFor } from '../shared/profiles.ts'
import type { RuntimeTurn } from '../shared/runtime'

const tools = {
  spawn_agent: 'delegate',
  read_files: 'read',
  search_codebase: 'read',
  coding_style: 'read',
  sleep: 'read',
  job_start: 'write',
  job_cancel: 'write',
  job_status: 'read',
  read_output: 'read',
  notebook_read: 'read',
  notebook_update: 'write',
  notebook_append: 'write',
  variables_read: 'read',
  variable_set: 'write',
  variable_delete: 'write',
  editor: 'write',
  apply_patch: 'write',
  run_commands: 'write',
  fetch_web_content: 'web',
} as const

export function turnConfig(input: RuntimeTurn) {
  const { profile, mode, folder, approval, sessionId } = input
  const toolPolicies = Object.fromEntries(
    Object.entries(tools).map(([name, category]) => [
      name,
      {
        autoApprove: approval === 'all' || (approval === 'read' && category === 'read'),
        enabled: mode === 'act' || category !== 'write',
      },
    ]),
  )
  const options = validateAdvanced(profile.advanced)
  const modelId = modelFor(profile, mode)
  const { thinking, reasoningEffort, thinkingBudgetTokens, contextWindow, compaction } = options
  const reasoning = thinking !== 'off' && !!(thinking || reasoningEffort || thinkingBudgetTokens)
  const connection = {
    providerId: profile.provider,
    baseUrl: profile.url,
    apiKey: input.key || 'local',
    headers: input.headers,
  }
  // The SDK otherwise budgets just 1024 input tokens for unknown summarizers.
  const summaryWindow = options.summaryWindow ?? contextWindow
  const summaryId = options.summaryModel
  const summarizer =
    compaction === 'agentic' && summaryId
      ? {
          ...connection,
          modelId: summaryId,
          modelInfo: summaryWindow ? { id: summaryId, contextWindow: summaryWindow } : undefined,
        }
      : undefined
  const config = {
    ...connection,
    modelId,
    temperature: options.temperature,
    maxTokensPerTurn: options.maxTokensPerTurn,
    maxIterations: options.maxIterations,
    execution: options.maxConsecutiveMistakes
      ? { maxConsecutiveMistakes: options.maxConsecutiveMistakes }
      : undefined,
    thinking: thinking ? thinking === 'on' : undefined,
    reasoningEffort: reasoning ? reasoningEffort : undefined,
    thinkingBudgetTokens: reasoning ? thinkingBudgetTokens : undefined,
    // Custom endpoints often supply only the model ID. Cline needs explicit
    // image capability both to read files and to serialize their image blocks.
    knownModels: {
      [modelId]: {
        id: modelId,
        contextWindow,
        capabilities: [
          'streaming',
          'tools',
          ...(options.imageInput ? (['images'] as const) : []),
          ...(reasoning ? (['reasoning', 'reasoning-effort'] as const) : []),
        ],
      },
    },
    compaction:
      compaction === 'off'
        ? { enabled: false }
        : compaction
          ? {
              enabled: true,
              strategy: compaction,
              preserveRecentTokens: compaction === 'agentic' ? options.preserveRecentTokens : undefined,
              summarizer,
            }
          : undefined,
    sessionId,
    cwd: folder,
    workspaceRoot: folder,
    mode,
    toolPolicies,
    enableTools: !options.textOnly,
    // turnTools registers the SDK spawn tool with the same approval callback as the parent.
    enableSpawnAgent: false,
    enableAgentTeams: false,
    systemPrompt: entryPrompt(mode === 'act', !!options.textOnly, options.imageInput),
  } satisfies CoreSessionConfig
  return { config, toolPolicies }
}
