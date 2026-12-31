export const efforts = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const
export type Advanced = {
  temperature?: number
  maxTokensPerTurn?: number
  contextWindow?: number
  thinking?: 'on' | 'off'
  reasoningEffort?: (typeof efforts)[number]
  thinkingBudgetTokens?: number
  maxIterations?: number
  maxConsecutiveMistakes?: number
  timeoutSeconds?: number
  imageInput?: boolean
  textOnly?: boolean
  compaction?: 'basic' | 'agentic' | 'off'
  preserveRecentTokens?: number
  summaryModel?: string
  summaryWindow?: number
}

// Construct a fresh allowlist at the IPC boundary. Blank fields inherit SDK defaults.
export function validateAdvanced(input: Advanced): Advanced {
  function count(value?: number) {
    if (value === undefined) return
    if (!Number.isSafeInteger(value) || value < 1) throw Error('Limits must be positive whole numbers.')
    return value
  }
  const { temperature, thinking, reasoningEffort, compaction } = input
  if (temperature !== undefined && (!Number.isFinite(temperature) || temperature < 0 || temperature > 2))
    throw Error('Temperature must be between 0 and 2.')
  if (
    (thinking !== undefined && !['on', 'off'].includes(thinking)) ||
    (compaction !== undefined && !['basic', 'agentic', 'off'].includes(compaction)) ||
    (reasoningEffort !== undefined && !efforts.includes(reasoningEffort))
  )
    throw Error('Invalid model options.')
  const contextWindow = count(input.contextWindow)
  const maxTokensPerTurn = count(input.maxTokensPerTurn)
  const timeoutSeconds = count(input.timeoutSeconds)
  if (timeoutSeconds && timeoutSeconds > 2147483) throw Error('Request timeout is too large.')
  if (contextWindow && maxTokensPerTurn && maxTokensPerTurn >= contextWindow)
    throw Error('The output limit must leave room for input in the context window.')
  return {
    temperature,
    thinking,
    reasoningEffort,
    compaction,
    contextWindow,
    maxTokensPerTurn,
    timeoutSeconds,
    maxIterations: count(input.maxIterations),
    maxConsecutiveMistakes: count(input.maxConsecutiveMistakes),
    thinkingBudgetTokens: count(input.thinkingBudgetTokens),
    preserveRecentTokens: count(input.preserveRecentTokens),
    summaryWindow: count(input.summaryWindow),
    summaryModel: input.summaryModel?.trim() || undefined,
    imageInput: input.imageInput !== false,
    textOnly: input.textOnly === true,
  }
}
