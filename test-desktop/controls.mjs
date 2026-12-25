import assert from 'node:assert/strict'
import { desktop } from './fixture.mjs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

desktop('Plan mode tools and headers', async ({ page, server, send }) => {
  const { requests, headers } = server
  await page.locator('.switch button').first().click()
  await send('Make a plan')
  await page.getByText('Hello developer', { exact: true }).first().waitFor()
  assert.equal(requests.at(-1).model, 'other')
  const available = requests.at(-1).tools.map((t) => t.function.name)
  for (const name of [
    'read_files',
    'search_codebase',
    'coding_style',
    'sleep',
    'notebook_read',
    'variables_read',
    'job_status',
    'read_output',
  ])
    assert.ok(available.includes(name), 'Missing Plan tool ' + name)
  assert.ok(!available.some((name) => name.endsWith('__ssh_exec') || name.startsWith('typst__')))
  assert.doesNotMatch(requests.at(-1).messages[0].content, /typst__|ssh__|run_commands/)
  for (const name of [
    'run_commands',
    'editor',
    'apply_patch',
    'job_start',
    'job_cancel',
    'notebook_update',
    'notebook_append',
    'variable_set',
    'variable_delete',
  ])
    assert.ok(!available.includes(name), 'Unexpected Plan tool ' + name)
  assert.ok(headers.every((h) => h.authorization === 'Bearer dummy'))
  assert.ok(headers.every((h) => h['x-tenant'] === 'alpha-private'))
})

desktop('questions, usage and unsent drafts', async ({ page, click, server, prompt, ready, send }) => {
  const ask = async (text) => {
    server.tool('ask_question', {
      question: 'Where should the report go?',
      options: ['README', 'New document'],
    })
    await send(text)
    await page.locator('.question').waitFor()
  }
  await ask('Prepare a report')
  const request = server.requests.at(-1)
  assert.ok(request.tools.some((t) => t.function.name === 'ask_question'))
  assert.equal(request.temperature, 0.42)
  assert.equal(request.max_tokens, 1234)
  assert.equal(request.reasoning_effort, 'high')
  if (process.env.CAPTURE) await page.screenshot({ path: 'release/question.png' })
  await click('Context usage')
  await page.keyboard.press('Escape')
  await page.locator('.question').waitFor()
  await click('New document')
  await ready()
  assert.ok(
    server.requests.at(-1).messages.some((m) => m.role === 'tool' && m.content === 'New document'),
  )
  await click('Context usage')
  const usage = page.locator('#context-usage')
  await usage.waitFor()
  assert.match(await usage.innerText(), /1,600\s+3,200/)
  assert.match(await page.getByLabel('Context usage').innerText(), /5%/)
  if (process.env.CAPTURE) await page.screenshot({ path: 'release/usage.png' })
  await page.keyboard.press('Escape')
  await click('New task')
  await page.locator('.task .nav').filter({ hasText: 'Prepare a report' }).click()
  await page.locator('.question-text').waitFor()
  assert.doesNotMatch(await page.locator('.thread').innerText(), /hook_context/)
  assert.match(await page.getByLabel('Context usage').innerText(), /5%/)
  await ask('Pick another location')
  await prompt.fill('my unsent draft')
  await page.getByLabel('Custom answer').fill('docs/notes.md')
  await page.getByLabel('Custom answer').press('Enter')
  await ready()
  assert.ok(
    server.requests.at(-1).messages.some((m) => m.role === 'tool' && m.content === 'docs/notes.md'),
  )
  assert.equal(await prompt.inputValue(), 'my unsent draft')
  await ask('Cancel question')
  const count = server.requests.length
  await click('Stop')
  await ready()
  assert.equal(server.requests.length, count)
  assert.equal(await page.locator('.question').count(), 0)
})

desktop(
  'sleep pauses the turn, reports its duration and can be stopped',
  async ({ page, click, server, ready, send }) => {
    server.tool('sleep', { seconds: 1 })
    const start = Date.now()
    await send('Wait before checking the job')
    await page.locator('.live').getByText('Sleeping for 1 second…').waitFor()
    assert.equal(server.requests.length, 1)
    await ready()
    assert.ok(Date.now() - start >= 1000)
    assert.equal(server.requests.length, 2)
    const result = server.requests.at(-1).messages.findLast((m) => m.role === 'tool')
    assert.match(result.content, /Slept for 1 second\. Check the job status/)
    await page.locator('summary').filter({ hasText: 'Slept for 1 second.' }).waitFor()

    server.tool('sleep', { seconds: 60 })
    await send('Wait one minute')
    await page.locator('.live').getByText('Sleeping for 60 seconds…').waitFor()
    const count = server.requests.length
    await click('Stop')
    await ready()
    assert.equal(server.requests.length, count)
    assert.doesNotMatch(await page.locator('.thread').innerText(), /Slept for 60 seconds/)
    await page.getByText('Wait cancelled', { exact: true }).waitFor()
    await send('Continue with another request')
    await ready()
    assert.equal(server.requests.length, count + 1)
  },
)

desktop(
  'sleep follows approval and text-only preferences',
  async ({ page, click, server, ready, send }) => {
    await click('Settings')
    await page.getByLabel('Tool approvals').selectOption('ask')
    await click('Save settings')
    await page.locator('dialog').waitFor({ state: 'detached' })
    server.tool('sleep', { seconds: 60 })
    await send('Wait for a minute')
    await page
      .locator('.review')
      .getByText(/Review · sleep/)
      .waitFor()
    await click('Reject')
    await ready()
    assert.doesNotMatch(JSON.stringify(server.requests.at(-1).messages), /Slept for 60 seconds/)
    await click('Settings')
    await page.getByText('Advanced model settings').click()
    await page.getByLabel('Tool calling').selectOption({ label: 'Text only' })
    await click('Save settings')
    await page.locator('dialog').waitFor({ state: 'detached' })
    await send('What tools are available?')
    await ready()
    assert.ok(!server.requests.at(-1).tools?.some((t) => t.function.name === 'sleep'))
  },
)

desktop('live command output', async ({ page, click, server, ready, send }) => {
  server.tool('run_commands', { commands: ['echo step-one; sleep 1; echo step-two >&2; sleep 1'] })
  await send('Show live progress')
  await click('Approve')
  const live = page.locator('.live pre')
  await live.getByText('step-one').waitFor()
  assert.doesNotMatch(await live.innerText(), /step-two/)
  await live.getByText(/step-two/).waitFor()
  if (process.env.CAPTURE) await page.screenshot({ path: 'release/live.png' })
  await ready()
  assert.equal(await live.count(), 0)
  await page.locator('summary time').waitFor()
  await page.locator('summary').filter({ hasText: 'Command output' }).click()
  await page
    .locator('details[open] pre')
    .getByText(/step-two/)
    .waitFor()
})

desktop('basic compaction and task history', async ({ page, click, server, ready, send }) => {
  const usage = page.locator('#context-usage')
  await click('Task memory')
  await page.locator('dialog summary').first().click()
  await page.getByLabel('Task instructions').fill('Always report temperature in kelvin-73')
  await click('Save changes')
  await page.getByRole('dialog', { name: 'Task memory' }).waitFor({ state: 'hidden' })
  server.stream(['alpha '.repeat(19000)], 0)
  await send('Fill the context window')
  await ready()
  await send('Summarize')
  await ready()
  await page.getByText('Context compacted', { exact: true }).waitFor()
  await click('Context usage')
  await usage.getByText(/Last compacted/).waitFor()
  await page.keyboard.press('Escape')
  await click('New task')
  await page.locator('.task .nav').filter({ hasText: 'Fill the context window' }).click()
  await page.locator('.thread .user').first().waitFor()
  await click('Context usage')
  await usage.getByText(/Last compacted/).waitFor()
  await page.keyboard.press('Escape')
  await send('Continue from compacted history')
  await ready()
  assert.match(JSON.stringify(server.requests.at(-1).messages), /Continue from compacted history/)
  assert.match(server.requests.at(-1).messages.find((m) => m.role === 'system').content, /kelvin-73/)
  assert.equal(await page.locator('.issue').count(), 0)
})

desktop(
  'agentic compaction preserves workflows',
  async ({ page, click, folder, server, ready, send }) => {
    await click('Settings')
    await page.getByText('Advanced model settings').click()
    await page
      .getByLabel('Context compaction')
      .selectOption({ label: 'Agentic · summarize with a model' })
    await page.getByLabel('Recent tokens to preserve').fill('10')
    await page.getByLabel('Summary model ID').fill('summary')
    await page.getByLabel('Summary context window (tokens)').fill('64000')
    await click('Save settings')
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    const flows = join(folder, '.cline', 'workflows')
    await mkdir(flows, { recursive: true })
    const workflow = join(flows, 'summarize.md')
    await writeFile(workflow, 'Remember task code tau-417.')
    server.stream(['bravo '.repeat(15000)], 0)
    await send('/workflow summarize Create material for a summary')
    await ready()
    await send('Use the summary')
    await ready()
    await page.getByText('Context compacted', { exact: true }).waitFor()
    assert.equal(server.requests.at(-2).model, 'summary')
    assert.equal(server.headers.at(-2)['x-tenant'], 'alpha-private')
    assert.equal(server.requests.at(-1).model, 'test')
    assert.doesNotMatch(JSON.stringify(server.requests.at(-1).messages), /bravo bravo/)
    assert.match(server.requests.at(-1).messages.find((m) => m.role === 'system').content, /tau-417/)
    await rm(workflow)
    if (process.env.CAPTURE) await page.screenshot({ path: 'release/compaction.png' })
  },
)

desktop(
  'OpenAI Responses uses the native SDK endpoint and clears credentials when switching',
  async ({ page, click, send, ready, server }) => {
    await click('Settings')
    await page.getByLabel('API format').selectOption('openai-native')
    const url = page.getByPlaceholder('https://server.example/v1')
    assert.equal(await url.inputValue(), 'https://api.openai.com/v1')
    assert.equal(await page.getByLabel('Header name').count(), 0)
    const key = page.getByPlaceholder('Optional')
    assert.equal(await key.inputValue(), '')
    await url.fill(server.url)
    await key.fill('dummy')
    await click('Save settings')
    server.tool('read_files', { files: [{ path: 'hello.md' }] })
    await send('Test native API')
    await ready()
    const request = server.requests.at(-1)
    assert.equal(server.requests.length, 2)
    assert.ok(
      request.input.some(
        (item) =>
          item.type === 'function_call_output' && JSON.stringify(item.output).includes('# Hello'),
      ),
    )
    assert.equal(request.store, false)
    assert.ok(Array.isArray(request.input))
    assert.ok(request.tools.some((t) => t.name === 'read_files'))
    assert.equal(server.headers.at(-1).authorization, 'Bearer dummy')
    await page.locator('article').filter({ hasText: 'Responses ready' }).waitFor()
  },
)
