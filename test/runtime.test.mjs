import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createActivityStream, readConversation } from '../src/runtime/activity.ts'
import { turnConfig } from '../src/runtime/turn-config.ts'

test('stream batches deltas in order across reasoning, tool results and approvals', () => {
  const events = []
  const stream = createActivityStream((event) => events.push(event))
  const text = (value) => stream.accept({ type: 'content_start', contentType: 'text', text: value })
  stream.accept({ type: 'content_start', contentType: 'reasoning', reasoning: 'thinking' })
  text('hello')
  text(' ')
  text('there')
  assert.equal(events.length, 2)
  stream.emit({ kind: 'ask', name: 'editor', id: 'review', input: '{}' })
  stream.accept({ type: 'content_start', contentType: 'tool', toolName: 'editor', input: {} })
  stream.accept({ type: 'content_end', contentType: 'tool', output: 'ok' })
  text('after tool')
  text('!')
  stream.finish()
  text('new turn')
  stream.finish()
  assert.deepEqual(
    events.map((e) => e.message?.role ?? e.kind),
    ['reasoning', 'assistant', 'delta', 'ask', 'tool', 'result', 'assistant', 'delta', 'assistant'],
  )
  assert.equal(events[2].text, ' there')
  assert.equal(events[7].text, '!')
})

test('resuming a conversation only unwraps SDK tags around user input', async () => {
  const text = '<user_input>one\ntwo</user_input>'
  const core = {
    readDisplayMessages: async () => [
      { message: { role: 'user', content: text } },
      { message: { role: 'assistant', content: [{ type: 'text', text }] } },
    ],
  }
  assert.deepEqual(await readConversation(core, 'id'), [
    { role: 'user', text: 'one\ntwo' },
    { role: 'assistant', text },
  ])
})

test('Plan and Act use the configured models and tool approvals', () => {
  const input = {
    folder: 'project',
    profile: { model: 'act', planModel: 'plan', url: 'https://example.test/v1' },
    approval: 'read',
    mode: 'plan',
    checkpoints: true,
    headers: { 'x-tenant': 'test' },
  }
  const plan = turnConfig(input)
  assert.equal(plan.config.modelId, 'plan')
  assert.equal(plan.config.headers['x-tenant'], 'test')
  assert.equal(plan.config.checkpoint.enabled, true)
  assert.equal(plan.toolPolicies.editor.enabled, false)
  assert.equal(plan.toolPolicies.read_files.autoApprove, true)
  assert.equal(plan.toolPolicies.fetch_web_content.autoApprove, false)
  const act = turnConfig({ ...input, mode: 'act', approval: 'ask' })
  assert.equal(act.config.modelId, 'act')
  assert.equal(act.toolPolicies.editor.enabled, true)
  assert.equal(act.toolPolicies.read_files.autoApprove, false)
  assert.equal(turnConfig({ ...input, profile: { model: 'default' } }).config.modelId, 'default')
})

test('SDK notices and failed tools appear inline while the turn reports terminal failures once', async () => {
  const events = []
  const activity = createActivityStream((event) => events.push(event))
  activity.accept({
    type: 'notice',
    metadata: { kind: 'provider_error_retry', providerError: 'Timed out', attempt: 2, maxRetries: 3 },
  })
  activity.accept({ type: 'content_end', contentType: 'tool', error: 'Read failed' })
  activity.accept({ type: 'error', recoverable: true, error: Error('Temporary error') })
  activity.accept({ type: 'error', recoverable: false, error: Error('Final failure') })
  assert.deepEqual(events[0], { kind: 'retry', text: 'Timed out', attempt: 2, maxRetries: 3 })
  assert.deepEqual(
    events.slice(1).map(({ message }) => [message.role, message.text]),
    [
      ['error', 'Read failed'],
      ['error', 'Temporary error'],
    ],
  )
  const core = {
    readDisplayMessages: async () => [
      {
        message: {
          role: 'user',
          content: [{ type: 'tool_result', is_error: true, content: 'Read failed' }],
        },
      },
      { message: { role: 'assistant', metadata: { displayRole: 'error' }, content: 'Final failure' } },
    ],
  }
  const rows = await readConversation(core, 'id')
  assert.deepEqual(rows[0], events[1].message)
  assert.equal(rows[1].role, 'error')
  assert.match(rows[1].hint, /continue/)
})
