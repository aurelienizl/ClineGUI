import assert from 'node:assert/strict'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { desktop } from './fixture.mjs'
import { setTimeout as delay } from 'node:timers/promises'

desktop(
  'rate limits, exhausted retries and manual recovery',
  async ({ page, click, server, prompt, ready, send }) => {
    const pending = page.locator('.issue[data-state="retrying"]')
    const failed = page.locator('.issue[data-state="failed"]')

    let start = server.requests.length
    server.fail(429, 2, 0.5)
    const time = performance.now()
    await send('Recover after rate limiting')
    await pending.getByText(/1 of 3/).waitFor()
    if (process.env.CAPTURE) await page.screenshot({ path: 'release/retry.png' })
    await pending.getByText(/2 of 3/).waitFor()
    await ready()
    assert.ok(performance.now() - time >= 950)
    assert.equal(server.requests.length - start, 3)
    assert.equal(await page.locator('.user').count(), 1)
    assert.equal(await page.locator('.issue').count(), 1)
    await page
      .locator('.issue[data-state="recovered"]')
      .getByText(/HTTP 429/)
      .first()
      .waitFor()
    await page.getByText('Hello developer', { exact: true }).waitFor()

    start = server.requests.length
    server.fail(503, 4, 0.25, 'Service unavailable. Please try again later. dummy alpha-private')
    await send('Help me complete the migration')
    await pending.waitFor()
    await prompt.fill('draft in progress')
    await ready()
    assert.equal(server.requests.length - start, 4)
    assert.equal(await prompt.inputValue(), 'draft in progress')
    await failed.getByRole('button', { name: 'Retry' }).waitFor()
    assert.match(await failed.textContent(), /503/)
    assert.doesNotMatch(await failed.textContent(), /dummy|alpha-private/)
    await failed
      .getByText(/HTTP 503/)
      .first()
      .waitFor()
    if (process.env.CAPTURE) await page.screenshot({ path: 'release/request-error.png' })
    await click('New task')
    await page.locator('.task .nav').filter({ hasText: 'Recover after rate limiting' }).click()
    await failed.getByRole('button', { name: 'Retry' }).waitFor()
    assert.doesNotMatch(await page.locator('.thread').textContent(), /dummy|alpha-private/)
    await prompt.fill('keep this draft')
    await click('Retry')
    await ready()
    assert.equal(server.requests.length - start, 5)
    assert.match(JSON.stringify(server.requests.at(-1).messages), /Help me complete the migration/)
    assert.doesNotMatch(JSON.stringify(server.requests.at(-1).messages), /alpha-private/)
    assert.equal(await page.locator('article').count(), 2)
    assert.equal(await failed.getByRole('button', { name: 'Retry' }).count(), 0)
    assert.equal(await prompt.inputValue(), 'keep this draft')
  },
)

desktop('credentials and cancellation during backoff', async ({ page, click, server, ready, send }) => {
  const failed = page.locator('.issue[data-state=failed]')
  const pending = page.locator('.issue[data-state=retrying]')
  let start
  server.fail(401, 1, 1, 'Check your credentials.')
  start = server.requests.length
  await send('Authentication check')
  await ready()
  assert.equal(server.requests.length - start, 1)
  assert.match(await failed.textContent(), /401/)

  // A discovery error in Settings must leave the failed chat request actionable.
  await click('Settings')
  await page.getByLabel('Header value', { exact: true }).fill('invalid')
  await page
    .locator('dialog')
    .getByText(/HTTP 401/)
    .waitFor()
  await click('Cancel')
  await failed.getByRole('button', { name: 'Retry' }).click()
  await ready()
  assert.equal(server.requests.at(-1).messages.at(-1).content, 'continue')

  await click('New task')
  server.fail(429, 1, 1)
  start = server.requests.length
  await send('Cancel during backoff')
  await pending.waitFor()
  await click('Stop')
  await ready()
  await page.locator('.issue[data-state="stopped"]').waitFor()
  await delay(1100)
  assert.equal(server.requests.length - start, 1)
})

desktop('interrupted streams and dropped requests', async ({ page, click, server, ready, send }) => {
  const failed = page.locator('.issue[data-state=failed]')
  const pending = page.locator('.issue[data-state=retrying]')
  let start
  server.interrupt('Partial answer')
  start = server.requests.length
  await send('Keep partial output')
  await ready()
  await failed.getByRole('button', { name: 'Retry' }).waitFor()
  await page.locator('article').getByText('Partial answer').waitFor()
  assert.equal(server.requests.length - start, 1)

  await click('Retry')
  await ready()
  const resumed = server.requests.at(-1).messages
  assert.ok(resumed.some((m) => m.content === 'Keep partial output'))
  assert.equal(resumed.at(-1).content, 'continue')
  await page.locator('article').getByText('Partial answer').waitFor()
  await page.locator('article').getByText('Hello developer').waitFor()

  await click('New task')
  server.interrupt()
  start = server.requests.length
  await send('Recover after interruption')
  await pending.waitFor()
  await ready()
  assert.equal(server.requests.length - start, 2)
  await page.locator('.issue[data-state="recovered"]').waitFor()

  await click('New task')
  server.fail(0, 1)
  start = server.requests.length
  await send('Recover after a dropped connection')
  await pending.waitFor()
  await ready()
  assert.equal(server.requests.length - start, 2)
  await page.locator('.issue[data-state="recovered"]').waitFor()
})

desktop(
  'retry before session start sends original request once and keeps new draft',
  async ({ page, server, prompt, ready, send, click, library }) => {
    await click('Task memory')
    await page.locator('dialog summary').first().click()
    await page.getByLabel('Task instructions').fill('Keep the draft through retry')
    await click('Save changes')
    const original = '/workflow missing-flow explain the test'
    await send(original)
    await page.getByRole('button', { name: 'Retry' }).waitFor()
    assert.equal(server.requests.length, 0)
    const tasks = join(library, 'task-data')
    const staged = await readdir(tasks).catch((e) => {
      if (e.code !== 'ENOENT') throw e
      return []
    })
    assert.deepEqual(staged, [])
    await prompt.fill('a different draft')
    await mkdir(join(library, 'workflows'), { recursive: true })
    await writeFile(join(library, 'workflows', 'missing-flow.md'), 'A fresh workflow.')
    await click('Retry')
    await ready()
    assert.equal(server.requests.length, 1)
    assert.equal(await prompt.inputValue(), 'a different draft')
    assert.equal(await page.locator('.user').count(), 1)
    assert.equal(await page.getByRole('button', { name: 'Retry' }).count(), 0)
    assert.match(JSON.stringify(server.requests[0].messages), /A fresh workflow/)
    assert.match(JSON.stringify(server.requests[0].messages), /Keep the draft through retry/)
    assert.equal((await readdir(tasks)).length, 1)
  },
)

desktop(
  'retry after approved tool uses its result without rerunning the command',
  async ({ page, click, server, ready, send, folder }) => {
    server.tool('run_commands', { commands: ['echo proof >> executed.txt && echo result-proof'] })
    await send('Run the test once')
    await page.locator('.review').waitFor()
    server.fail(401, 1)
    await click('Approve')
    await ready()
    await click('Retry')
    await ready()
    assert.match(JSON.stringify(server.requests.at(-1).messages), /result-proof/)
    assert.equal(server.requests.at(-1).messages.at(-1).content, 'continue')
    assert.equal(await readFile(join(folder, 'executed.txt'), 'utf8'), 'proof\n')
  },
)
