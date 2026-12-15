import type { CoreSessionConfig } from '@cline/sdk'
import { validateAdvanced } from '../shared/advanced.ts'
import { modelFor } from '../shared/profiles.ts'
import type { RuntimeTurn } from '../shared/runtime'

const tools = {
  read_files: 'read',
  search_codebase: 'read',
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
    providerId: 'openai-compatible',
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
    knownModels:
      contextWindow || reasoning
        ? {
            [modelId]: {
              id: modelId,
              contextWindow,
              capabilities: reasoning
                ? ['streaming', 'tools', 'reasoning', 'reasoning-effort']
                : undefined,
            },
          }
        : undefined,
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
    enableSpawnAgent: false,
    enableAgentTeams: false,
    systemPrompt:
      'You are Cline, a developer assistant working on ' +
      (process.platform === 'win32' ? 'Windows' : process.platform) +
      ' in ' +
      folder +
      (options.textOnly
        ? '. Answer using the supplied context. Tools are unavailable. '
        : '. Use targeted searches and file reads to inspect the workspace. Treat @paths in the user prompt as file references. Verify edits with relevant project checks. Respect user decisions and do not retry rejected actions. ') +
      (mode === 'plan'
        ? 'Plan only. Do not modify files.'
        : options.textOnly
          ? 'Describe any proposed changes.'
          : 'Implement requested changes and summarize results.'),
  } satisfies CoreSessionConfig
  return { config, toolPolicies }
}
