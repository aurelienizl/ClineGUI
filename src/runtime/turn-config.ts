import type { CoreSessionConfig } from '@cline/sdk'
import { validateAdvanced } from '../shared/advanced.ts'
import { modelFor } from '../shared/profiles.ts'
import type { RuntimeTurn } from '../shared/runtime'

const tools = {
  spawn_agent: 'delegate',
  read_files: 'read',
  search_codebase: 'read',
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
    // turnTools registers the SDK spawn tool with the same approval callback as the parent.
    enableSpawnAgent: false,
    enableAgentTeams: false,
    systemPrompt:
      'You are Cline. Your local workspace is ' +
      JSON.stringify(folder) +
      ' on ' +
      process.platform +
      '. Keep answers concise. Follow applicable rules and task instructions within the current mode. Distinguish the local workspace from remote targets. ' +
      (mode === 'plan' ? 'Plan only. Do not execute commands or change state. ' : '') +
      (options.textOnly
        ? 'Tools are unavailable. Use supplied context only. Ask essential questions in chat and describe proposed checks or changes without claiming execution.'
        : 'When requested or useful for independent work, use spawn_agent with a focused systemPrompt and a self-contained task. Independent calls can run together. Give each child a distinct scope, then verify and synthesize the returned evidence. Use the provided tools to gather evidence. Treat @paths as local file references. Use ask_question when a required detail is missing. Respect rejected actions and never bypass a disabled tool. ' +
          (mode === 'plan'
            ? 'Use read-only tools. Explain which checks require Act.'
            : 'Start with read-only checks. Implement only requested changes and verify the outcome.')),
  } satisfies CoreSessionConfig
  return { config, toolPolicies }
}
