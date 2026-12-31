import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateAdvanced } from '../src/shared/advanced.ts'
import { turnConfig } from '../src/runtime/turn-config.ts'
import { recordUsage } from '../src/shared/usage.ts'
import { createActivityStream } from '../src/runtime/activity.ts'
import { observeRequests } from '../src/runtime/requests.ts'

function config(advanced) {
  return turnConfig({
    profile: {
      provider: 'openai-compatible',
      model: 'main',
      planModel: 'plan',
      url: 'http://example.test/v1',
      advanced,
    },
    key: 'dummy',
    headers: { 'x-test': 'value' },
    mode: 'plan',
    folder: 'work',
  }).config
}
test('blank model options use SDK defaults and invalid settings are rejected', () => {
  const defaults = config({})
  assert.ok(defaults.knownModels.plan.capabilities.includes('images'))
  assert.ok(!config({ imageInput: false }).knownModels.plan.capabilities.includes('images'))
  assert.equal(defaults.compaction, undefined)
  assert.equal(defaults.enableTools, true)
  for (const entry of [
    { temperature: NaN },
    { temperature: 2.1 },
    { maxIterations: 1.5 },
    { timeoutSeconds: -1 },
    { maxTokensPerTurn: 4096, contextWindow: 4096 },
    { reasoningEffort: 'unrecognized' },
    { compaction: 'bad' },
  ])
    assert.throws(() => validateAdvanced(entry))
  assert.equal(validateAdvanced({ temperature: 0 }).temperature, 0)
})
test('overrides follow the active model and agentic summaries use the same connection', () => {
  const options = {
    temperature: 0,
    contextWindow: 32000,
    maxTokensPerTurn: 1200,
    maxIterations: 12,
    maxConsecutiveMistakes: 4,
    thinking: 'on',
    reasoningEffort: 'high',
    thinkingBudgetTokens: 700,
    compaction: 'agentic',
    summaryModel: 'summary',
    preserveRecentTokens: 5000,
  }
  const turn = config(options)
  assert.equal(turn.knownModels.plan.contextWindow, 32000)
  assert.equal(turn.maxIterations, 12)
  assert.equal(turn.execution.maxConsecutiveMistakes, 4)
  assert.equal(turn.thinkingBudgetTokens, 700)
  assert.equal(turn.compaction.preserveRecentTokens, 5000)
  assert.deepEqual(turn.compaction.summarizer, {
    modelId: 'summary',
    modelInfo: { id: 'summary', contextWindow: 32000 },
    providerId: turn.providerId,
    apiKey: turn.apiKey,
    headers: turn.headers,
    baseUrl: turn.baseUrl,
  })
  assert.equal(
    config({ ...options, summaryWindow: 64000 }).compaction.summarizer.modelInfo.contextWindow,
    64000,
  )
  const disabled = config({ ...options, thinking: 'off', compaction: 'off', textOnly: true })
  assert.equal(disabled.thinking, false)
  assert.equal(disabled.reasoningEffort, undefined)
  assert.equal(disabled.thinkingBudgetTokens, undefined)
  assert.equal(disabled.enableTools, false)
  assert.deepEqual(disabled.compaction, { enabled: false })
})
test('per-request timeout preserves user cancellation without announcing a retry', async () => {
  const events = []
  const controller = new AbortController()
  const observer = observeRequests(
    (e) => events.push(e),
    async (_, init) => {
      controller.abort()
      init.signal.throwIfAborted()
    },
    20,
  )
  await assert.rejects(observer.fetch('url', { signal: controller.signal }), { name: 'AbortError' })
  assert.deepEqual(events, [])
})
test('tool updates batch by call, bound large output and flush before the final result', () => {
  const events = []
  const activity = createActivityStream((e) => events.push(e))
  const update = (toolCallId, chunk) =>
    activity.accept({ type: 'content_update', toolCallId, contentType: 'tool', update: { chunk } })
  update('a', 'one')
  update('b', 'x'.repeat(80000))
  update('a', 'two')
  assert.equal(events.length, 0)
  activity.accept({
    type: 'content_end',
    contentType: 'tool',
    toolName: 'run_commands',
    toolCallId: 'a',
    durationMs: 203,
    output: [{ result: 'complete', success: true }],
  })
  assert.deepEqual(events[0], { kind: 'progress', id: 'a', text: 'onetwo' })
  assert.equal(events[1].id, 'b')
  assert.equal(events[1].text.length, 32768)
  assert.equal(events[2].completed, 'a')
  assert.equal(events[2].durationMs, 203)
  assert.equal(events[2].message.text, 'complete')
})
test('usage distinguishes last request and total including reasoning and cache', () => {
  const usage = { totals: {} }
  recordUsage(usage, {
    inputTokens: 1100,
    outputTokens: 20,
    cacheReadTokens: 50,
    reasoningTokenCount: 3,
  })
  recordUsage(usage, {
    inputTokens: 500,
    outputTokens: 60,
    cacheReadTokens: 10,
    reasoningTokenCount: 12,
  })
  recordUsage(usage, { inputTokens: 0, outputTokens: 0 })
  assert.equal(usage.latest.inputTokens, 500)
  assert.deepEqual(usage.totals, {
    inputTokens: 1600,
    outputTokens: 80,
    cacheReadTokens: 60,
    reasoningTokenCount: 15,
  })
})
