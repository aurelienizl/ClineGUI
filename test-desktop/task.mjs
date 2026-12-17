import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { desktop } from './fixture.mjs'

const result = (server) => server.requests.at(-1).messages.findLast((m) => m.role === 'tool')?.content
desktop(
  'persistent task instructions, private notes and pins',
  async ({ click, page, send, server, ready, restart }) => {
    await click('Task notebook')
    await page.getByLabel('Task instructions').fill('Always use UTC-4321')
    await page.getByLabel('Notebook', { exact: true }).fill('personal-482')
    if (process.env.CAPTURE) await page.screenshot({ path: 'release/notebook.png' })
    await click('Save notes')
    await page.getByRole('dialog', { name: 'Task notebook' }).waitFor({ state: 'hidden' })
    await send('Task memory')
    await ready()
    const request = () => JSON.stringify(server.requests.at(-1))
    assert.match(request(), /UTC-4321/)
    assert.doesNotMatch(request(), /personal-482/)
    await click('Pin response to notebook')
    assert.match(
      await page.getByLabel('Notebook', { exact: true }).inputValue(),
      /personal-482.*Hello developer/s,
    )
    await page.getByLabel('Share notebook', { exact: false }).check()
    await click('Save notes')
    await page.getByRole('dialog', { name: 'Task notebook' }).waitFor({ state: 'hidden' })
    await send('Recall')
    await ready()
    assert.match(request(), /personal-482/)
    await click('New task')
    await send('Check isolation')
    await ready()
    assert.doesNotMatch(request(), /personal-482|UTC-4321/)
    const reopened = await restart()
    await reopened.locator('.task .nav').filter({ hasText: 'Task memory' }).click()
    await reopened.locator('article').first().waitFor()
    await reopened.getByTitle('Task notebook').click()
    assert.match(await reopened.getByLabel('Notebook', { exact: true }).inputValue(), /personal-482/)
  },
)
desktop(
  'local jobs stay alive after a turn, support paging and cancellation',
  async ({ click, page, send, server, ready }) => {
    server.tool('job_start', { command: 'echo running-123; sleep 40' })
    await send('Run in background')
    await click('Approve')
    await ready()
    const id = result(server)?.match(/[0-9a-f]{32}/)?.[0]
    assert.ok(id, result(server))
    await click('Jobs and output')
    await page.locator('dialog pre').filter({ hasText: 'running-123' }).waitFor()
    if (process.env.CAPTURE) await page.screenshot({ path: 'release/jobs.png' })
    await click('Close jobs')
    server.tool('read_output', { id })
    await send('Read first bytes')
    await ready()
    assert.match(result(server), /running-123/)
    await click('Jobs and output')
    await click('Stop job')
    await page
      .locator('dialog .entries')
      .getByText(/stopped/)
      .waitFor()
    await click('Close jobs')
    server.tool('job_status', {})
    await send('Status')
    await ready()
    assert.match(result(server), /stopped/)
  },
)
desktop(
  'large command results are available across turns without flooding context',
  async ({ click, page, send, server, ready, folder }) => {
    await writeFile(join(folder, 'large.txt'), 'a'.repeat(50000) + 'inspect-middle' + 'z'.repeat(50000))
    server.tool('run_commands', { commands: ['cat large.txt'] })
    await send('Produce lots of text')
    await click('Approve')
    await ready()
    const content = result(server)
    const id = content?.match(/Output ([a-f0-9]{32})/)?.[1]
    assert.ok(id, content?.slice(0, 200))
    assert.ok(content.length < 12500)
    await click('View saved output')
    await page.locator('dialog pre').waitFor()
    await click('Next page')
    await click('Latest output')
    await page.locator('dialog pre').filter({ hasText: 'zzzzzz' }).waitFor()
    await click('Close jobs')
    server.tool('read_output', { id, offset: 49990, length: 40 })
    await send('Check middle')
    await ready()
    assert.match(result(server), /inspect-middle/)
  },
)
desktop(
  'large built-in file results are paged before reaching the model',
  async ({ server, send, ready, folder }) => {
    await writeFile(join(folder, 'bulk.txt'), 'alpha beta gamma delta\n'.repeat(900))
    server.tool('read_files', { files: [{ path: 'bulk.txt' }] })
    await send('Read bulk')
    await ready()
    const value = result(server)
    assert.ok(
      value?.includes('[Output ') && value.length < 12500,
      value?.length + ' ' + value?.slice(0, 200),
    )
  },
)
