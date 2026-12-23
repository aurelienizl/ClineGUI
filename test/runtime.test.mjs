import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createActivityStream, readConversation } from '../src/runtime/activity.ts'
import { prepareHistory } from '../src/runtime/conversation.ts'
import { sleepTool } from '../src/runtime/sleep.ts'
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
    readMessages: async () => [
      { role: 'user', content: text },
      { role: 'assistant', content: [{ type: 'text', text }] },
    ],
  }
  assert.deepEqual(await readConversation(core, 'id'), [
    { role: 'user', text: 'one\ntwo', sourceIndex: 0 },
    { role: 'assistant', text },
  ])
})

test('edits can only replace matching prompts in their workspace and keep previous usage', async () => {
  const metrics = { inputTokens: 10, outputTokens: 3 }
  const history = [
    { role: 'user', content: '<user_input>first</user_input>' },
    { role: 'assistant', content: 'first answer', metrics },
    { role: 'user', content: [{ type: 'tool_result', content: 'second' }] },
    { role: 'user', content: '<user_input>second</user_input>', metadata: { displayRole: 'status' } },
    { role: 'user', content: [{ type: 'text', text: '<user_input>second</user_input>' }] },
    { role: 'assistant', content: 'discarded answer', metrics },
  ]
  const core = { readMessages: async () => history, get: async () => ({ cwd: 'project' }) }
  const replace = (sourceIndex, before = 'second', folder = 'project') =>
    prepareHistory(core, { sessionId: 'session', folder, edit: { sourceIndex, before } })
  assert.deepEqual(await replace(4), {
    previous: history.slice(0, 4),
    retainedUsage: { latest: metrics, totals: metrics },
  })
  for (const index of [-1, 0, 1, 2, 3, 10]) await assert.rejects(replace(index), /Reopen/)
  await assert.rejects(replace(4, 'second', 'other'), /Reopen/)
  await assert.rejects(replace(4, 'stale'), /Reopen/)
})

test('Plan and Act use the configured models and tool approvals', () => {
  const input = {
    folder: 'project',
    profile: {
      provider: 'openai-compatible',
      model: 'act',
      planModel: 'plan',
      url: 'https://example.test/v1',
      advanced: {},
    },
    approval: 'read',
    mode: 'plan',
    headers: { 'x-tenant': 'test' },
  }
  const plan = turnConfig(input)
  assert.match(plan.config.systemPrompt, /Plan only.*Do not execute commands/)
  assert.equal(plan.config.modelId, 'plan')
  assert.equal(plan.config.headers['x-tenant'], 'test')
  assert.deepEqual(plan.toolPolicies.spawn_agent, { enabled: true, autoApprove: false })
  assert.equal(plan.toolPolicies.editor.enabled, false)
  assert.equal(plan.toolPolicies.fetch_web_content.autoApprove, false)
  const act = turnConfig({ ...input, mode: 'act', approval: 'ask' })
  assert.match(act.config.systemPrompt, /ask_question.*revoke and rotate/)
  assert.match(act.config.systemPrompt, /read-only checks/)
  assert.doesNotMatch(plan.config.systemPrompt, /run_commands|job_start|job_cancel/)
  const text = turnConfig({ ...input, profile: { ...input.profile, advanced: { textOnly: true } } })
  assert.match(text.config.systemPrompt, /Plan only.*Tools are unavailable/)
  assert.doesNotMatch(text.config.systemPrompt, /ask_question/)
  assert.equal(act.config.modelId, 'act')
  assert.equal(act.toolPolicies.editor.enabled, true)
  for (const name of [
    'read_files',
    'search_codebase',
    'sleep',
    'notebook_read',
    'variables_read',
    'job_status',
    'read_output',
  ]) {
    assert.deepEqual(plan.toolPolicies[name], { enabled: true, autoApprove: true }, name)
    assert.deepEqual(act.toolPolicies[name], { enabled: true, autoApprove: false }, name)
  }
  assert.equal(
    turnConfig({ ...input, profile: { ...input.profile, model: 'default', planModel: '' } }).config
      .modelId,
    'default',
  )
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
    readMessages: async () => [
      {
        role: 'user',
        content: [{ type: 'tool_result', is_error: true, content: 'Read failed' }],
      },
      { role: 'assistant', metadata: { displayRole: 'error' }, content: 'Final failure' },
    ],
  }
  const rows = await readConversation(core, 'id')
  assert.deepEqual(rows[0], events[1].message)
  assert.equal(rows[1].role, 'error')
  assert.equal(rows[1].retry, 'continue')
})

test('sleep validates durations and aborts even the longest wait', { timeout: 2000 }, async () => {
  const controller = new AbortController()
  const updates = []
  const context = { signal: controller.signal, emitUpdate: (text) => updates.push(text) }
  for (const input of [
    null,
    {},
    { seconds: '1' },
    { seconds: 0 },
    { seconds: -1 },
    { seconds: 1.5 },
    { seconds: 3601 },
    { seconds: 1, command: 'test' },
  ]) {
    assert.equal((await sleepTool.execute(input, context)).isError, true)
  }
  assert.equal(updates.length, 0)
  const pending = sleepTool.execute({ seconds: 3600 }, context)
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  await assert.rejects(sleepTool.execute({ seconds: 1 }, context), { name: 'AbortError' })
  assert.equal(updates.length, 1)
  assert.match(updates[0], /Sleeping for 3600 seconds/)
})

test('credentials are withheld from model history and tool output while auth stays intact', async () => {
  const { modelGuard, privatePath } = await import('../src/runtime/confidential.ts')
  for (const path of ['.env.local', 'C:\\work\\.ssh\\config', 'signing.key', 'folder/.npmrc'])
    assert.ok(privatePath(path))
  for (const path of ['.env.example', 'src/key.ts']) assert.ok(!privatePath(path))
  const turn = {
    key: 'fixture-api-key',
    headers: { authorization: 'Bearer fixture-header' },
    servers: [
      { transport: { type: 'stdio', env: { SSH_PASSWORD: 'fixture-password', SSH_HOST: 'staging' } } },
    ],
  }
  const { send } = modelGuard(turn, async (_, init) => init)
  const messages = [
    { role: 'system', content: 'staging fixture-header' },
    { role: 'user', content: [{ type: 'text', text: 'fixture-api-key' }] },
    {
      role: 'assistant',
      tool_calls: [{ function: { arguments: JSON.stringify({ input: 'fixture-password' }) } }],
    },
    { role: 'tool', content: '-----BEGIN OPENSSH PRIVATE KEY-----\nfixture-pem' },
  ]
  const output = await send('test', { body: JSON.stringify({ messages }), headers: turn.headers })
  assert.equal(output.redirect, 'error')
  assert.deepEqual(output.headers, turn.headers)
  assert.doesNotMatch(output.body, /fixture-/)
  assert.match(output.body, /staging/)
  assert.match(output.body, /withheld/)

  const native = modelGuard({ ...turn, profile: { provider: 'openai-native' } }, async (_, init) => init)
  const input = [
    { role: 'user', content: [{ type: 'input_text', text: 'fixture-header' }] },
    { type: 'function_call', arguments: JSON.stringify({ value: 'fixture-api-key' }) },
    { type: 'function_call_output', output: 'fixture-password' },
    { type: 'function_call_output', output: [{ type: 'input_text', text: 'fixture-password' }] },
  ]
  const response = await native.send('test', {
    headers: turn.headers,
    body: JSON.stringify({ instructions: 'fixture-password', input, store: true }),
  })
  assert.equal(JSON.parse(response.body).store, false)
  assert.equal(response.redirect, 'error')
  assert.deepEqual(response.headers, turn.headers)
  assert.doesNotMatch(response.body, /fixture-/)
})
