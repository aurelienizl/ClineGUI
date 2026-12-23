import assert from 'node:assert/strict'
import { desktop } from './fixture.mjs'

const task = 'Check the project greeting'
const delegate = { systemPrompt: 'Review a single file for readability.', task }
desktop(
  'subagents inherit connection settings, tool approvals and report to the parent',
  async ({ click, send, server, page, ready }) => {
    await click('Task memory')
    await click('Variables 0')
    await click('Add variable')
    await page.getByLabel('Variable name').fill('SOURCE')
    await page.getByLabel('Variable value').fill('hello.md')
    await click('Save changes')
    await page.getByRole('dialog', { name: 'Task memory' }).waitFor({ state: 'hidden' })
    server.tool('spawn_agent', delegate)
    await send('Ask for a second opinion')
    await page
      .locator('.review pre')
      .getByText(/project greeting/)
      .waitFor()
    server.tool('run_commands', { commands: ['cat {{SOURCE}}'] })
    await click('Approve')
    await page
      .locator('.review')
      .getByText(/Subagent · Check the project greeting/)
      .waitFor()
    const child = server.requests.at(-1)
    assert.equal(child.model, 'test')
    assert.match(JSON.stringify(child.messages), /Warn the parent to alert the user/)
    assert.equal(server.headers.at(-1)['x-tenant'], 'alpha-private')
    assert.ok(!child.tools.some((t) => t.function.name === 'spawn_agent'))
    assert.match(JSON.stringify(child.messages), /readability/)
    assert.match(await page.locator('.review pre').innerText(), /cat hello.md/)
    assert.ok(
      !child.tools.some((t) =>
        ['variable_set', 'notebook_update', 'notebook_append'].includes(t.function.name),
      ),
    )
    await page.locator('.agent[data-state="Needs approval"]').click()
    await page.getByRole('button', { name: 'Stop agent' }).waitFor()
    server.stream(['Greeting looks clear. [Read the greeting](hello.md#L1)'], 0)
    await click('Approve')
    await ready()
    const response = server.requests.at(-1).messages.findLast((m) => m.role === 'tool')
    assert.match(response.content, /Greeting looks clear/)
    assert.equal(server.requests.length, 4)
    assert.match(JSON.stringify(server.requests[2].messages), /# Hello/)
    await page
      .locator('.inspector')
      .getByText(/Greeting looks clear/)
      .waitFor()
    await page.locator('.inspector summary').click()
    assert.match(await page.locator('.inspector').innerText(), /# Hello/)
    if (process.env.CAPTURE) await page.screenshot({ path: 'release/delegation.png' })
    await click('New task')
    await page.locator('.task .nav').first().click()
    await page.locator('.agent').first().click()
    assert.match(await page.locator('.inspector').innerText(), /Greeting looks clear/)
    assert.equal(await page.locator('.task .nav').count(), 1)
    await page.locator('.inspector').getByRole('button', { name: 'Read the greeting' }).click()
    await page.locator('.cm-content').getByText('# Hello').waitFor()
    await click('Close editor')
    await page
      .locator('.inspector')
      .getByText(/Greeting looks clear/)
      .waitFor()
  },
)

desktop('Plan delegates with a read-only tool set', async ({ click, send, page, server, ready }) => {
  await page.locator('.switch button').first().click()
  server.tool('spawn_agent', delegate)
  await send('Plan a review')
  await click('Approve')
  await ready()
  const child = server.requests[1]
  assert.equal(child.model, 'other')
  const tools = child.tools.map((t) => t.function.name)
  assert.ok(tools.includes('read_files'))
  assert.ok(
    !tools.some(
      (name) =>
        ['editor', 'apply_patch', 'run_commands', 'spawn_agent', 'job_start', 'variable_set'].includes(
          name,
        ) || name.endsWith('__ssh_exec'),
    ),
  )
})

desktop(
  'two delegated tasks return separate reports in one parent turn',
  async ({ click, send, page, server, ready }) => {
    server.tool('spawn_agent', delegate, {
      task: 'Check formatting',
      systemPrompt: 'Review whitespace.',
    })
    await send('/skill code-review hello.md')
    await click('Approve')
    await click('Approve')
    await ready()
    assert.equal(server.requests.length, 4)
    assert.match(JSON.stringify(server.requests[0].messages), /test coverage reviews/)
    const children = server.requests.slice(1, 3).map((r) => JSON.stringify(r.messages))
    assert.equal(children.filter((c) => c.includes('whitespace')).length, 1)
    assert.equal(children.filter((c) => c.includes('readability')).length, 1)
    assert.equal(server.requests.at(-1).messages.filter((m) => m.role === 'tool').length, 2)
    assert.equal(await page.locator('.agents').count(), 1)
    assert.equal(await page.locator('.agent[data-state="Complete"]').count(), 2)
    assert.match(JSON.stringify(server.requests.at(-1).messages), /reconcile the evidence/)
  },
)

desktop(
  'Stop cancels two concurrent child tools and leaves the conversation usable',
  async ({ click, send, page, server, ready }) => {
    server.tool('spawn_agent', delegate, { ...delegate, task: 'Check filenames' })
    await send('Ask both children to wait')
    await page.locator('.review').waitFor()
    server.tool('sleep', { seconds: 60 })
    server.tool('sleep', { seconds: 60 })
    await click('Approve')
    await click('Approve')
    await page.locator('.agent').filter({ hasText: /sleep/ }).nth(1).waitFor()
    await click('Stop')
    await ready()
    assert.equal(server.requests.length, 3)
    await send('Next request')
    await ready()
    assert.equal(server.requests.length, 4)
  },
)

desktop(
  'stop one agent during approval without cancelling its sibling or parent',
  async ({ click, send, page, server, ready }) => {
    server.tool('spawn_agent', delegate, { ...delegate, task: 'Check formatting' })
    await send('Check the greeting and formatting')
    await page.locator('.review').waitFor()
    server.tool('run_commands', { commands: ['cat hello.md'] })
    await click('Approve')
    await click('Approve')
    await page.locator('.agent[data-state="Needs approval"]').click()
    await page
      .locator('.review pre')
      .getByText(/cat hello/)
      .waitFor()
    if (process.env.CAPTURE) await page.screenshot({ path: 'release/agent-review.png' })
    await click('Stop agent')
    await ready()
    assert.equal(await page.locator('.review').count(), 0)
    assert.equal(await page.locator('.agent[data-state="Stopped"]').count(), 1)
    assert.equal(await page.locator('.agent[data-state="Complete"]').count(), 1)
    assert.equal(server.requests.length, 4)
    assert.match(JSON.stringify(server.requests.at(-1).messages), /Stopped by the user/)
  },
)

desktop(
  'stop one running child while its sibling finishes the turn',
  async ({ click, send, page, server, ready }) => {
    server.tool('spawn_agent', delegate, { ...delegate, task: 'Check formatting' })
    server.tool('sleep', { seconds: 60 })
    await send('Run both checks')
    await click('Approve')
    await click('Approve')
    await page.locator('.agent').filter({ hasText: 'sleep' }).click()
    await click('Stop agent')
    await ready()
    assert.equal(await page.locator('.agent[data-state="Stopped"]').count(), 1)
    assert.equal(await page.locator('.agent[data-state="Complete"]').count(), 1)
    assert.equal(server.requests.length, 4)
    assert.match(JSON.stringify(server.requests.at(-1).messages), /Stopped by the user/)
  },
)

desktop(
  'a failed child keeps its HTTP status and masked upstream reason after the SDK retries',
  async ({ click, send, page, server, ready }) => {
    const assignment = task + ' and check the formatting of the release notes.'.repeat(4)
    server.tool('spawn_agent', { ...delegate, task: assignment })
    await send('Check the release notes')
    await page.locator('.review').waitFor()
    server.tool('run_commands', { commands: ['exit 1'] })
    await click('Approve')
    await page
      .locator('.review')
      .getByText(/Subagent · Check the project greeting/)
      .waitFor()
    server.fail(503, 4, 0.4, 'Provider returned error', {
      raw: JSON.stringify({ error: { message: 'No capacity for dummy on alpha-private' } }),
    })
    await click('Approve')
    await page
      .locator('.agent')
      .getByText(/Retrying request · 1 of 3/)
      .waitFor()
    await ready()
    assert.equal(server.requests.length, 7)
    for (const request of server.requests.slice(2, 6))
      assert.deepEqual(request.messages, server.requests[2].messages)
    const report = server.requests.at(-1).messages.findLast((m) => m.role === 'tool').content
    assert.match(report, /HTTP 503/)
    assert.match(report, /No capacity/)
    assert.doesNotMatch(report, /dummy|alpha-private/)
    await page.locator('.agent[data-state="Failed"]').click()
    assert.equal(await page.locator('.inspector summary .failed').count(), 1)
    const details = await page.locator('.inspector').innerText()
    assert.match(details, /HTTP 503/)
    assert.match(details, /No capacity/)
    assert.doesNotMatch(details, /dummy|alpha-private|Retrying request/)
    assert.equal(details.split(task).length, 2)
    assert.equal(await page.locator('.issue').count(), 0)
    await click('New task')
    await page.locator('.task .nav').first().click()
    await page.locator('.agent[data-state="Failed"]').click()
    assert.match(await page.locator('.inspector').innerText(), /No capacity/)
  },
)
